import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type JSX } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useTranslation } from 'react-i18next';
import {
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type { LyricsCandidate, LyricsMeta, LyricsResult } from '../api/types';
import { api } from '../app/session';
import { parseLrc, type LyricLine } from '../player/lyrics';
import { useBackButtonClose } from './backbutton';
import { coverSrc } from './cover';
import { formatMs } from './format';
import { useProviders } from './hooks';
import {
  classifyDurationDiff,
  formatLyricsOffset,
  formatLyricsSourceBadge,
  hasValidLrcTimestamp,
  parseOffsetSecondsToMs,
  translateProviderName,
} from './lyricsHelpers';
import { TabPanel, Tabs } from './primitives';
import { useToast } from './toast';

export interface LyricsMatchTrack {
  track_ref: string;
  title: string;
  artist: string;
  duration_ms: number;
}

export interface LyricsMatchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  track: LyricsMatchTrack;
  meta: LyricsMeta | null;
  onApplied: (res: LyricsResult | null) => void;
}

interface PreviewEntry {
  status: 'loading' | 'loaded' | 'empty';
  lines: LyricLine[];
  hasTranslation: boolean;
}

const KNOWN_LYRICS_PROVIDERS = new Set(['ncm', 'qq']);

export function LyricsMatchDialog(props: LyricsMatchDialogProps): JSX.Element {
  const { open, onOpenChange, track, meta, onApplied } = props;
  const { t } = useTranslation();
  const { show, showError } = useToast();
  const enabledProviders = useProviders();

  useBackButtonClose(open, onOpenChange);

  const [tab, setTab] = useState<'search' | 'custom'>('search');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // --- Tab 1: 搜索匹配 ---
  const [query, setQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState('all');
  const [serverProviders, setServerProviders] = useState<string[]>([]);
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [expandedRef, setExpandedRef] = useState<string | null>(null);
  const [previewCache, setPreviewCache] = useState<Record<string, PreviewEntry>>({});
  const searchSeqRef = useRef(0);
  const previewLoadingRef = useRef(new Set<string>());

  // --- Tab 2: 自定义 LRC ---
  const [customLrc, setCustomLrc] = useState('');
  const [customTlrc, setCustomTlrc] = useState('');
  const [offsetSec, setOffsetSec] = useState('0');
  const [customError, setCustomError] = useState<string | null>(null);
  const lrcFileInputRef = useRef<HTMLInputElement | null>(null);
  const tlrcFileInputRef = useRef<HTMLInputElement | null>(null);

  const providerOptions = useMemo(() => {
    if (serverProviders.length > 0) return serverProviders;
    return (enabledProviders ?? [])
      .map((p) => p.id)
      .filter((id) => KNOWN_LYRICS_PROVIDERS.has(id));
  }, [enabledProviders, serverProviders]);

  const runSearch = useCallback(
    (qText: string, provider: string, trackRef: string) => {
      const trimmed = qText.trim();
      if (!trimmed) return;
      const seq = ++searchSeqRef.current;
      setSearching(true);
      setExpandedRef(null);
      void api
        .searchLyrics({
          q: trimmed,
          trackRef,
          provider: provider === 'all' ? undefined : provider,
        })
        .then((res) => {
          if (seq !== searchSeqRef.current) return;
          setCandidates(res.candidates);
          setHasSearched(true);
          if (res.providers.length > 0) {
            if (provider === 'all') {
              setServerProviders(res.providers);
            } else {
              setServerProviders((prev) => {
                const merged = new Set(prev);
                for (const p of res.providers) merged.add(p);
                return Array.from(merged);
              });
            }
          }
        })
        .catch((err: unknown) => {
          if (seq !== searchSeqRef.current) return;
          setCandidates([]);
          setHasSearched(true);
          showError(err);
        })
        .finally(() => {
          if (seq === searchSeqRef.current) setSearching(false);
        });
    },
    [showError],
  );

  // 打开弹窗或切歌时预填推荐关键词并自动触发首次搜索
  const suggestedQuery = meta?.suggested_query;
  const initialOffsetMs = meta?.offset_ms ?? 0;
  useEffect(() => {
    if (!open) return;
    const initialQuery = (suggestedQuery || track.title || '').trim();
    setTab('search');
    setQuery(initialQuery);
    setSelectedProvider('all');
    setCandidates([]);
    setHasSearched(false);
    setExpandedRef(null);
    setCustomLrc('');
    setCustomTlrc('');
    setOffsetSec(initialOffsetMs === 0 ? '0' : String(initialOffsetMs / 1000));
    setCustomError(null);
    if (initialQuery) {
      runSearch(initialQuery, 'all', track.track_ref);
    }
    // 仅在 open 打开或 track_ref 切换时重置并自动搜索，不因 meta 细微变化打断用户输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, track.track_ref]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    runSearch(query, selectedProvider, track.track_ref);
  };

  const handleProviderPick = (provider: string) => {
    setSelectedProvider(provider);
    if (query.trim()) {
      runSearch(query, provider, track.track_ref);
    }
  };

  const handleTogglePreview = (candidateRef: string) => {
    if (expandedRef === candidateRef) {
      setExpandedRef(null);
      return;
    }
    setExpandedRef(candidateRef);
    if (previewCache[candidateRef] || previewLoadingRef.current.has(candidateRef)) {
      return;
    }
    previewLoadingRef.current.add(candidateRef);
    setPreviewCache((prev) => ({
      ...prev,
      [candidateRef]: { status: 'loading', lines: [], hasTranslation: false },
    }));
    void api
      .lyrics(candidateRef)
      .then((res) => {
        if (!res || res.type !== 'lrc' || !res.lrc.trim()) {
          setPreviewCache((prev) => ({
            ...prev,
            [candidateRef]: { status: 'empty', lines: [], hasTranslation: false },
          }));
          return;
        }
        const parsed = parseLrc(res.lrc, res.tlrc);
        const hasTranslation =
          Boolean(res.tlrc?.trim()) || parsed.some((line) => line.translation !== undefined);
        setPreviewCache((prev) => ({
          ...prev,
          [candidateRef]: {
            status: parsed.length > 0 ? 'loaded' : 'empty',
            lines: parsed,
            hasTranslation,
          },
        }));
      })
      .catch(() => {
        setPreviewCache((prev) => ({
          ...prev,
          [candidateRef]: { status: 'empty', lines: [], hasTranslation: false },
        }));
      })
      .finally(() => {
        previewLoadingRef.current.delete(candidateRef);
      });
  };

  const handleBindCandidate = (candidate: LyricsCandidate) => {
    setBusyAction(`bind:${candidate.track_ref}`);
    void api
      .updateLyrics({
        track_ref: track.track_ref,
        mode: 'manual',
        matched_track_ref: candidate.track_ref,
        offset_ms: 0,
      })
      .then((res) => {
        show(t('lyrics.toastBound', { title: candidate.title }));
        onApplied(res);
        onOpenChange(false);
      })
      .catch(showError)
      .finally(() => setBusyAction(null));
  };

  const handleMarkNone = () => {
    setBusyAction('none');
    void api
      .updateLyrics({ track_ref: track.track_ref, mode: 'none' })
      .then((res) => {
        show(t('lyrics.toastMarkedNone'));
        onApplied(res);
        onOpenChange(false);
      })
      .catch(showError)
      .finally(() => setBusyAction(null));
  };

  const handleResetAuto = () => {
    setBusyAction('reset');
    void api
      .rematchLyrics(track.track_ref)
      .then((res) => {
        show(t('lyrics.toastReset'));
        onApplied(res);
        onOpenChange(false);
      })
      .catch(showError)
      .finally(() => setBusyAction(null));
  };

  const handleImportFile = async (
    file: File | undefined,
    setter: (text: string) => void,
    clearErr?: boolean,
  ) => {
    if (!file) return;
    try {
      const content = await file.text();
      setter(content);
      if (clearErr) setCustomError(null);
    } catch (err) {
      showError(err);
    }
  };

  const handleSaveCustom = (e: FormEvent) => {
    e.preventDefault();
    if (!hasValidLrcTimestamp(customLrc)) {
      setCustomError(t('lyrics.customInvalid'));
      return;
    }
    const parsedOffset = parseOffsetSecondsToMs(offsetSec);
    if (parsedOffset === null) {
      setOffsetSec('0');
    }
    const offsetMs = parsedOffset ?? 0;
    setCustomError(null);
    setBusyAction('custom');
    void api
      .updateLyrics({
        track_ref: track.track_ref,
        mode: 'custom',
        lrc: customLrc,
        tlrc: customTlrc.trim() ? customTlrc : undefined,
        offset_ms: offsetMs,
      })
      .then((res) => {
        show(t('lyrics.toastCustomSaved'));
        onApplied(res);
        onOpenChange(false);
      })
      .catch(showError)
      .finally(() => setBusyAction(null));
  };

  const statusText = formatLyricsSourceBadge(meta, t, 'full');
  const busy = busyAction !== null;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[59] bg-black/65"
        />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="material-dialog pop-enter fixed top-1/2 left-1/2 z-[60] flex max-h-[88vh] w-[min(94vw,680px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-lg border border-hairline bg-panel-2"
        >
          {/* 头部：标题 + 当前曲目摘要 + 状态与快捷动作 */}
          <div className="flex-none border-b border-hairline px-5 pt-5 pb-4 sm:px-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <DialogPrimitive.Title className="font-display text-lg font-semibold text-paper">
                  {t('lyrics.matchDialogTitle')}
                </DialogPrimitive.Title>
                <p className="mt-1 truncate text-[13px] text-muted">
                  <span className="font-medium text-paper">{track.title}</span>
                  {track.artist ? <span> · {track.artist}</span> : null}
                  {track.duration_ms > 0 ? (
                    <span className="font-mono text-[12px] text-faint tabular-nums">
                      {' '}
                      · {formatMs(track.duration_ms)}
                    </span>
                  ) : null}
                </p>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  className="grid h-8 w-8 flex-none place-items-center rounded-full text-muted transition hover:bg-[var(--hover)] hover:text-paper"
                >
                  <X className="h-4.5 w-4.5" />
                </button>
              </DialogPrimitive.Close>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="inline-flex max-w-full items-center truncate rounded-full border border-hairline bg-panel px-2.5 py-0.5 text-[12px] text-paper">
                  {statusText}
                </span>
                {meta && meta.offset_ms !== 0 && (
                  <span className="inline-flex items-center rounded-full border border-hairline bg-panel px-2 py-0.5 font-mono text-[11px] text-muted tabular-nums">
                    {t('lyrics.offsetLabel')} {formatLyricsOffset(meta.offset_ms)}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy || meta?.source === 'none'}
                  onClick={handleMarkNone}
                  className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-[12px] text-muted transition hover:border-faint hover:bg-[var(--hover)] hover:text-paper disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {busyAction === 'none' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Ban className="h-3.5 w-3.5" />
                  )}
                  <span>{t('lyrics.markNone')}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleResetAuto}
                  className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-[12px] text-muted transition hover:border-faint hover:bg-[var(--hover)] hover:text-paper disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {busyAction === 'reset' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  <span>{t('lyrics.resetAuto')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* 主体：搜索匹配 / 自定义 LRC 双 Tab */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
            <Tabs
              tabs={[
                { value: 'search', label: t('lyrics.tabSearch') },
                { value: 'custom', label: t('lyrics.tabCustom') },
              ]}
              value={tab}
              onValueChange={(v) => setTab(v === 'custom' ? 'custom' : 'search')}
            >
              <TabPanel value="search">
                <form onSubmit={handleSearchSubmit} className="flex gap-2">
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('lyrics.searchPlaceholder')}
                    className="min-w-0 flex-1 rounded-md border border-hairline bg-panel px-3 py-2 text-[13.5px] text-paper placeholder:text-faint focus:border-accent focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={searching || !query.trim()}
                    className="inline-flex flex-none items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-[13px] font-medium text-on-accent transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {searching ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    <span>{t('lyrics.searchAction')}</span>
                  </button>
                </form>

                {/* 平台筛选芯片 */}
                {providerOptions.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleProviderPick('all')}
                      className={`inline-flex items-center rounded-full border px-3 py-1 text-[12px] transition ${
                        selectedProvider === 'all'
                          ? 'border-accent bg-accent-soft font-medium text-paper'
                          : 'border-hairline bg-panel text-muted hover:border-faint hover:text-paper'
                      }`}
                    >
                      {t('lyrics.allProviders')}
                    </button>
                    {providerOptions.map((providerId) => (
                      <button
                        key={providerId}
                        type="button"
                        onClick={() => handleProviderPick(providerId)}
                        className={`inline-flex items-center rounded-full border px-3 py-1 text-[12px] transition [&_.provider-icon]:h-4 [&_.provider-icon]:w-4 [&_.provider-label]:gap-1.5 ${
                          selectedProvider === providerId
                            ? 'border-accent bg-accent-soft font-medium text-paper'
                            : 'border-hairline bg-panel text-muted hover:border-faint hover:text-paper'
                        }`}
                      >
                        {translateProviderName(providerId, t)}
                      </button>
                    ))}
                  </div>
                )}

                {/* 候选列表 */}
                <div className="mt-4 space-y-2.5">
                  {searching && candidates.length === 0 && (
                    <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{t('common.loading')}</span>
                    </div>
                  )}

                  {!searching && hasSearched && candidates.length === 0 && (
                    <p className="py-10 text-center text-[13px] text-faint">
                      {t('lyrics.noResults')}
                    </p>
                  )}

                  {candidates.map((candidate) => {
                    const isCurrent = candidate.track_ref === meta?.matched_track_ref;
                    const diff = classifyDurationDiff(candidate.duration_ms, track.duration_ms);
                    const expanded = expandedRef === candidate.track_ref;
                    const preview = previewCache[candidate.track_ref];
                    const isBinding = busyAction === `bind:${candidate.track_ref}`;

                    const diffText = diff
                      ? diff.kind === 'same'
                        ? t('lyrics.durationDiffSame')
                        : diff.kind === 'ahead'
                          ? t('lyrics.durationDiffAhead', { diff: formatMs(diff.diffMs) })
                          : t('lyrics.durationDiffBehind', { diff: formatMs(diff.diffMs) })
                      : null;

                    const diffClass =
                      diff?.tone === 'match'
                        ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400 [[data-scheme=light]_&]:text-emerald-700'
                        : diff?.tone === 'far'
                          ? 'border-hairline bg-transparent text-faint opacity-75'
                          : 'border-hairline bg-panel-2 text-muted';

                    return (
                      <div
                        key={candidate.track_ref}
                        className={`rounded-lg border p-3 transition ${
                          isCurrent
                            ? 'border-accent/60 bg-accent-soft/40'
                            : 'border-hairline bg-panel'
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            {candidate.cover_url ? (
                              <img
                                src={coverSrc(candidate.cover_url)}
                                alt=""
                                className="h-11 w-11 flex-none rounded object-cover"
                              />
                            ) : (
                              <div className="h-11 w-11 flex-none rounded bg-panel-2" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-[14px] font-medium text-paper">
                                  {candidate.title}
                                </span>
                                {isCurrent && (
                                  <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-on-accent">
                                    <Check className="h-3 w-3" />
                                    {t('lyrics.currentMatch')}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[12px] text-muted">
                                {candidate.artist}
                                {candidate.album ? (
                                  <span className="text-faint"> · {candidate.album}</span>
                                ) : null}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-muted">
                                <span className="inline-flex items-center rounded bg-panel-2 px-1.5 py-0.5 text-[11px] text-muted">
                                  {translateProviderName(candidate.provider, t)}
                                </span>
                                {candidate.duration_ms > 0 && (
                                  <span className="font-mono text-faint tabular-nums">
                                    {formatMs(candidate.duration_ms)}
                                  </span>
                                )}
                                {diffText && (
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] tabular-nums ${diffClass}`}
                                  >
                                    {diffText}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-none items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleTogglePreview(candidate.track_ref)}
                              className="inline-flex items-center gap-1 rounded-full border border-hairline px-3 py-1 text-[12px] text-muted transition hover:border-faint hover:bg-[var(--hover)] hover:text-paper"
                            >
                              <span>
                                {expanded ? t('lyrics.hidePreview') : t('lyrics.preview')}
                              </span>
                              {expanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleBindCandidate(candidate)}
                              className="inline-flex items-center gap-1 rounded-full bg-accent px-3.5 py-1 text-[12px] font-medium text-on-accent transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {isBinding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <span>{t('lyrics.useLyrics')}</span>
                            </button>
                          </div>
                        </div>

                        {/* 展开歌词预览 */}
                        {expanded && (
                          <div className="mt-3 border-t border-hairline pt-2.5">
                            {!preview || preview.status === 'loading' ? (
                              <div className="flex items-center gap-2 py-3 text-[12px] text-muted">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                <span>{t('lyrics.previewLoading')}</span>
                              </div>
                            ) : preview.status === 'empty' ? (
                              <p className="py-2 text-[12px] text-faint">
                                {t('lyrics.previewEmpty')}
                              </p>
                            ) : (
                              <div>
                                {preview.hasTranslation && (
                                  <div className="mb-1.5 flex items-center">
                                    <span className="inline-flex items-center rounded-full border border-accent/35 bg-accent-soft px-2 py-0.5 text-[11px] text-paper">
                                      {t('lyrics.hasTranslation')}
                                    </span>
                                  </div>
                                )}
                                <ol className="max-h-44 space-y-1.5 overflow-y-auto rounded-md border border-hairline bg-panel-2/70 px-3 py-2 text-[12px]">
                                  {preview.lines.map((line, index) => (
                                    <li
                                      key={`${line.timeMs}:${index}`}
                                      className="flex items-baseline gap-2.5"
                                    >
                                      <span className="flex-none font-mono text-[11px] text-faint tabular-nums">
                                        {formatMs(line.timeMs)}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-paper/90">{line.text}</p>
                                        {line.translation !== undefined && (
                                          <p className="text-muted">{line.translation}</p>
                                        )}
                                      </div>
                                    </li>
                                  ))}
                                </ol>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </TabPanel>

              <TabPanel value="custom">
                <form onSubmit={handleSaveCustom} className="space-y-4">
                  {/* LRC 原文 */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="lyrics-custom-lrc"
                        className="text-[13px] font-medium text-paper"
                      >
                        {t('lyrics.customLrcLabel')}
                      </label>
                      <input
                        ref={lrcFileInputRef}
                        type="file"
                        accept=".lrc,.txt,text/plain"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleImportFile(file, setCustomLrc, true);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => lrcFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-[12px] text-muted transition hover:border-faint hover:bg-[var(--hover)] hover:text-paper"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{t('lyrics.importLrcFile')}</span>
                      </button>
                    </div>
                    <textarea
                      id="lyrics-custom-lrc"
                      rows={8}
                      value={customLrc}
                      onChange={(e) => {
                        setCustomLrc(e.target.value);
                        if (customError) setCustomError(null);
                      }}
                      placeholder={t('lyrics.customLrcPlaceholder')}
                      className="w-full rounded-md border border-hairline bg-panel p-3 font-mono text-[12.5px] leading-relaxed text-paper placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                    {customError && (
                      <p className="mt-1.5 text-[12px] text-[#E06C61]">{customError}</p>
                    )}
                  </div>

                  {/* 翻译 LRC（可选） */}
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="lyrics-custom-tlrc"
                        className="text-[13px] font-medium text-paper"
                      >
                        {t('lyrics.customTlrcLabel')}
                      </label>
                      <input
                        ref={tlrcFileInputRef}
                        type="file"
                        accept=".lrc,.txt,text/plain"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          void handleImportFile(file, setCustomTlrc);
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => tlrcFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-[12px] text-muted transition hover:border-faint hover:bg-[var(--hover)] hover:text-paper"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{t('lyrics.importTlrcFile')}</span>
                      </button>
                    </div>
                    <textarea
                      id="lyrics-custom-tlrc"
                      rows={4}
                      value={customTlrc}
                      onChange={(e) => setCustomTlrc(e.target.value)}
                      placeholder={t('lyrics.customTlrcPlaceholder')}
                      className="w-full rounded-md border border-hairline bg-panel p-3 font-mono text-[12.5px] leading-relaxed text-paper placeholder:text-faint focus:border-accent focus:outline-none"
                    />
                  </div>

                  {/* 初始时间偏移 */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-hairline bg-panel px-3 py-2.5">
                    <div className="min-w-0">
                      <label
                        htmlFor="lyrics-custom-offset"
                        className="block text-[13px] font-medium text-paper"
                      >
                        {t('lyrics.offsetLabel')}
                      </label>
                      <p className="text-[11.5px] text-faint">{t('lyrics.offsetTooltip')}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="lyrics-custom-offset"
                        type="number"
                        step="0.1"
                        inputMode="decimal"
                        value={offsetSec}
                        onChange={(e) => setOffsetSec(e.target.value)}
                        className="w-24 rounded-md border border-hairline bg-panel-2 px-2.5 py-1.5 text-right font-mono text-[13px] text-paper tabular-nums focus:border-accent focus:outline-none"
                      />
                      <span className="font-mono text-[12px] text-muted">s</span>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <DialogPrimitive.Close asChild>
                      <button
                        type="button"
                        className="rounded-full border border-hairline px-4 py-1.5 text-[13px] text-muted transition hover:border-faint hover:text-paper"
                      >
                        {t('common.cancel')}
                      </button>
                    </DialogPrimitive.Close>
                    <button
                      type="submit"
                      disabled={busy || !customLrc.trim()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-1.5 text-[13px] font-medium text-on-accent transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {busyAction === 'custom' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>{t('lyrics.saveCustom')}</span>
                    </button>
                  </div>
                </form>
              </TabPanel>
            </Tabs>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
