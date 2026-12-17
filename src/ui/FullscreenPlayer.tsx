/**
 * 全屏沉浸舞台：浏览器即画布。静态背景（深压虚化封面底 + 双极光团 +
 * 均一暗纱 + 暗角）由封面取色驱动；桌面端封面静止陈列，
 * chrome（关闭/点播者/时间）在活动后 2.8s 自动隐去（连同光标），底部通栏
 * 发丝进度线贯穿视口。播放位置永远由服务端五元组推算，无任何本地进度状态。
 * 纯观赏视图：桌面端无任何控制按钮（控制在 PlayerBar），歌词手动滚动
 * 接管焦点、停滚 5s 自动恢复跟踪（见 LyricsPanel）。
 */
import { useCallback, useEffect, useReducer, useRef, useState, type JSX } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Loader2, Pause, Play, RotateCcw, Search } from 'lucide-react';
import type { LyricsMeta, LyricsResult } from '../api/types';
import { api, client } from '../app/session';
import { audio, renderer } from '../app/player';
import type { Playback } from '../protocol/types';
import type { LyricLine } from '../player/lyrics';
import { activeLineIndex } from '../player/lyrics';
import { extractGlowColors } from './glow';
import { ArtistLinks } from './artist';
import { coverSrc, originalCoverSrc } from './cover';
import { SimilarButton } from './SimilarButton';
import { pushOverlayCloser, removeOverlayCloser } from './backbutton';
import { LyricsPanel } from './LyricsPanel';
import { LyricsMatchDialog } from './LyricsMatchDialog';
import { formatLyricsOffset, formatLyricsSourceBadge } from './lyricsHelpers';
import { formatClock, formatMs } from './format';
import { useToast } from './toast';

type NameOf = (id: string, snapshot?: string) => string;

export function FullscreenPlayer(props: {
  playback: Playback;
  nameOf: NameOf;
  lines: LyricLine[] | null;
  lyricsMeta: LyricsMeta | null;
  lyricsLoading: boolean;
  onLyricsApplied: (res: LyricsResult | null) => void;
  onClose: () => void;
}): JSX.Element {
  const { playback, nameOf, lines, lyricsMeta, lyricsLoading, onLyricsApplied, onClose } = props;
  const { t } = useTranslation();
  const { show, showError } = useToast();
  const current = playback.current!; // 挂载方保证 current 非空
  const editable = lyricsMeta?.editable === true;

  const [, forceTick] = useReducer((x: number) => x + 1, 0);
  const [glow, setGlow] = useState<[string, string] | null>(null);
  // 移动端视图：封面 ↔ 歌词（点击切换）。everSwitched：首挂载时非活动视图
  // 用静态 view-hidden（0 透明度），避免 view-leave 动画从 1 起步闪一帧
  const [view, setView] = useState<'cover' | 'lyrics'>('cover');
  const [everSwitched, setEverSwitched] = useState(false);
  const switchView = useCallback((v: 'cover' | 'lyrics') => {
    setView(v);
    setEverSwitched(true);
  }, []);
  // chrome 自动隐去：活动后 2.8s 无操作即淡出（光标同隐），任何指针活动唤醒
  const [chromeVisible, setChromeVisible] = useState(true);
  const [controlsHovered, setControlsHovered] = useState(false);
  const [matchDialogOpen, setMatchDialogOpen] = useState(false);
  const matchDialogOpenRef = useRef(false);
  matchDialogOpenRef.current = matchDialogOpen;
  const idleTimerRef = useRef<number | null>(null);
  // 退出动画：先滑下再卸载（280ms 与 CSS transition 对齐）
  const [closing, setClosing] = useState(false);
  const closePlayer = useCallback(() => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 280);
  }, [closing, onClose]);

  const wake = useCallback(() => {
    setChromeVisible(true);
    if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => setChromeVisible(false), 2800);
  }, []);

  // 切歌或不可编辑时关闭匹配弹窗并清空未完成的偏移调整状态
  const [pendingOffsetMs, setPendingOffsetMs] = useState<number | null>(null);
  const [resettingLyrics, setResettingLyrics] = useState(false);
  const trackRefRef = useRef(current.track_ref);
  trackRefRef.current = current.track_ref;
  const onLyricsAppliedRef = useRef(onLyricsApplied);
  onLyricsAppliedRef.current = onLyricsApplied;
  const desiredOffsetRef = useRef<number | null>(null);
  const offsetInFlightRef = useRef(false);

  useEffect(() => {
    setMatchDialogOpen(false);
    setPendingOffsetMs(null);
    desiredOffsetRef.current = null;
  }, [current.track_ref]);

  useEffect(() => {
    if (!editable) setMatchDialogOpen(false);
  }, [editable]);

  const flushOffsetQueue = useCallback(() => {
    if (offsetInFlightRef.current) return;
    const target = desiredOffsetRef.current;
    if (target === null) return;
    const targetTrackRef = trackRefRef.current;
    offsetInFlightRef.current = true;
    void (async () => {
      let lastRes: LyricsResult | null = null;
      let lastSent = target;
      try {
        while (desiredOffsetRef.current !== null && trackRefRef.current === targetTrackRef) {
          const nextMs = desiredOffsetRef.current;
          desiredOffsetRef.current = null;
          lastSent = nextMs;
          lastRes = await api.updateLyrics({
            track_ref: targetTrackRef,
            mode: 'offset',
            offset_ms: nextMs,
          });
        }
        if (trackRefRef.current === targetTrackRef && lastRes) {
          onLyricsAppliedRef.current(lastRes);
          show(t('lyrics.toastOffsetSaved', { offset: formatLyricsOffset(lastSent) }));
        }
      } catch (err) {
        if (trackRefRef.current === targetTrackRef) {
          desiredOffsetRef.current = null;
          showError(err);
        }
      } finally {
        offsetInFlightRef.current = false;
        if (trackRefRef.current === targetTrackRef) {
          if (desiredOffsetRef.current !== null) {
            flushOffsetQueue();
          } else {
            setPendingOffsetMs(null);
          }
        }
      }
    })();
  }, [show, showError, t]);

  const serverOffsetMs = lyricsMeta?.offset_ms ?? 0;
  const displayOffsetMs = pendingOffsetMs ?? serverOffsetMs;

  const adjustOffset = (nextMs: number) => {
    const rounded = Math.round(nextMs);
    desiredOffsetRef.current = rounded;
    setPendingOffsetMs(rounded);
    flushOffsetQueue();
  };

  const handleQuickReset = () => {
    if (resettingLyrics) return;
    const targetTrackRef = current.track_ref;
    setResettingLyrics(true);
    void api
      .rematchLyrics(targetTrackRef)
      .then((res) => {
        if (trackRefRef.current !== targetTrackRef) return;
        show(t('lyrics.toastReset'));
        onLyricsAppliedRef.current(res);
      })
      .catch(showError)
      .finally(() => {
        if (trackRefRef.current === targetTrackRef) setResettingLyrics(false);
      });
  };

  // 进度/歌词高亮 1s 重算；ESC 关闭；打开期间锁定背景滚动；压入返回键栈
  useEffect(() => {
    const id = setInterval(forceTick, 1000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !matchDialogOpenRef.current) {
        closePlayer();
      }
    };
    document.addEventListener('keydown', onKey);
    // 全屏期间锁死背景滚动：body/html 之外，外壳的滚动容器是 <main>（overflow-y-auto），
    // 只锁 body 挡不住触摸链；逐个锁 main 并在清理时恢复
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const scrollLocks: HTMLElement[] = [];
    for (const m of document.querySelectorAll<HTMLElement>('main')) {
      const cs = getComputedStyle(m);
      if (cs.overflowY === 'auto' || cs.overflowY === 'scroll') {
        m.style.overflow = 'hidden';
        scrollLocks.push(m);
      }
    }
    pushOverlayCloser('fullscreen-player', closePlayer);
    wake();
    const idle = idleTimerRef.current;
    return () => {
      clearInterval(id);
      if (idle !== null) window.clearTimeout(idle);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      document.documentElement.style.overflow = '';
      for (const m of scrollLocks) m.style.overflow = '';
      removeOverlayCloser('fullscreen-player');
    };
  }, [closePlayer, onClose, wake]);

  // 起播提前量窗口内推算值为负（本曲还没开始）：钳到 0 再拿去渲染进度条/时间/歌词。
  // 个人暂停时显示本地停住位置（房间仍在播）。
  const personalPaused = renderer.isPersonalPaused;
  const shouldBe = playback.playing
    ? playback.position_ms + (client.clock.serverNow() - playback.updated_at) * playback.rate
    : playback.position_ms;
  const pos = Math.max(
    0,
    Math.min(personalPaused ? audio.currentTime * 1_000 : shouldBe, current.duration_ms),
  );
  const pct = current.duration_ms > 0 ? (pos / current.duration_ms) * 100 : 0;

  const grabGlow = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const colors = extractGlowColors(e.currentTarget);
    if (colors) setGlow(colors);
  };

  const effectiveChromeVisible = chromeVisible || controlsHovered || matchDialogOpen;
  const chromeFade = `transition-opacity duration-500 ${
    effectiveChromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
  }`;

  const lyricsSourceCompact = editable
    ? formatLyricsSourceBadge(lyricsMeta, t, 'compact')
    : '';

  const lyricsEmptyText =
    editable && lyricsMeta?.source === 'none'
      ? t('lyrics.markedNone')
      : editable && lyricsMeta?.source === 'unmatched'
        ? t('lyrics.unmatched')
        : t('lyrics.unavailable');

  const lyricsToolbar = (align: 'center' | 'left') => {
    if (!editable) return null;
    const isDesktopBar = align === 'left';
    const earlierTitle = `${t('lyrics.offsetEarlier')} · ${t('lyrics.offsetTooltip')}`;
    const laterTitle = `${t('lyrics.offsetLater')} · ${t('lyrics.offsetTooltip')}`;
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerEnter={isDesktopBar ? () => setControlsHovered(true) : undefined}
        onPointerLeave={
          isDesktopBar
            ? () => {
                setControlsHovered(false);
                wake();
              }
            : undefined
        }
        className={`flex-none pt-3 ${isDesktopBar ? `flex justify-start ${chromeFade}` : 'flex justify-center'}`}
      >
        <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-x-2 gap-y-1.5 rounded-2xl border border-white/12 bg-black/30 px-3 py-1.5 text-[12px] text-paper/90 [[data-scheme=light]_&]:border-black/10 [[data-scheme=light]_&]:bg-white/60">
          {lyricsSourceCompact && (
            <span className="max-w-[12rem] truncate text-muted">{lyricsSourceCompact}</span>
          )}
          <span className="hidden h-3 w-px bg-white/15 sm:inline-block [[data-scheme=light]_&]:bg-black/15" />
          <div
            role="group"
            aria-label={t('lyrics.offsetLabel')}
            title={t('lyrics.offsetTooltip')}
            className="inline-flex items-center gap-0.5 font-mono text-[11.5px] tabular-nums"
          >
            <button
              type="button"
              title={earlierTitle}
              aria-label={`${t('lyrics.offsetEarlier')} 1s`}
              onClick={() => adjustOffset(displayOffsetMs - 1000)}
              className="rounded px-1.5 py-0.5 text-muted transition hover:bg-white/10 hover:text-paper [[data-scheme=light]_&]:hover:bg-black/8"
            >
              -1s
            </button>
            <button
              type="button"
              title={earlierTitle}
              aria-label={`${t('lyrics.offsetEarlier')} 0.5s`}
              onClick={() => adjustOffset(displayOffsetMs - 500)}
              className="rounded px-1.5 py-0.5 text-muted transition hover:bg-white/10 hover:text-paper [[data-scheme=light]_&]:hover:bg-black/8"
            >
              -0.5s
            </button>
            <button
              type="button"
              disabled={displayOffsetMs === 0}
              title={t('lyrics.offsetReset')}
              aria-label={`${t('lyrics.offsetLabel')} ${formatLyricsOffset(displayOffsetMs)} (${t('lyrics.offsetReset')})`}
              onClick={() => adjustOffset(0)}
              className="min-w-[3.4rem] rounded px-1.5 py-0.5 text-center font-medium text-paper transition hover:bg-white/10 disabled:cursor-default disabled:opacity-75 disabled:hover:bg-transparent [[data-scheme=light]_&]:hover:bg-black/8"
            >
              {formatLyricsOffset(displayOffsetMs)}
            </button>
            <button
              type="button"
              title={laterTitle}
              aria-label={`${t('lyrics.offsetLater')} 0.5s`}
              onClick={() => adjustOffset(displayOffsetMs + 500)}
              className="rounded px-1.5 py-0.5 text-muted transition hover:bg-white/10 hover:text-paper [[data-scheme=light]_&]:hover:bg-black/8"
            >
              +0.5s
            </button>
            <button
              type="button"
              title={laterTitle}
              aria-label={`${t('lyrics.offsetLater')} 1s`}
              onClick={() => adjustOffset(displayOffsetMs + 1000)}
              className="rounded px-1.5 py-0.5 text-muted transition hover:bg-white/10 hover:text-paper [[data-scheme=light]_&]:hover:bg-black/8"
            >
              +1s
            </button>
          </div>
          <span className="hidden h-3 w-px bg-white/15 sm:inline-block [[data-scheme=light]_&]:bg-black/15" />
          <button
            type="button"
            onClick={() => setMatchDialogOpen(true)}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-muted transition hover:bg-white/10 hover:text-paper [[data-scheme=light]_&]:hover:bg-black/8"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{t('lyrics.changeLyrics')}</span>
          </button>
        </div>
      </div>
    );
  };

  const lyricsBlock = (align: 'center' | 'left') => {
    if (lyricsLoading || lines === null) {
      return <p className="pt-24 text-center text-sm text-faint">{t('lyrics.loading')}</p>;
    }
    if (lines.length === 0) {
      if (!editable) {
        return (
          <LyricsPanel
            lines={lines}
            activeIndex={-1}
            emptyText={t('lyrics.unavailable')}
            large
            align={align}
          />
        );
      }
      return (
        <div
          className={`flex h-full flex-col justify-center ${
            align === 'center' ? 'items-center text-center' : 'items-start text-left'
          }`}
        >
          <p className="text-[15px] text-faint">{lyricsEmptyText}</p>
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-4 flex flex-wrap items-center gap-2.5"
          >
            <button
              type="button"
              onClick={() => setMatchDialogOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-[13px] font-medium text-on-accent transition hover:brightness-105"
            >
              <Search className="h-3.5 w-3.5" />
              <span>{t('lyrics.searchMatch')}</span>
            </button>
            {lyricsMeta?.source === 'none' && (
              <button
                type="button"
                disabled={resettingLyrics}
                onClick={handleQuickReset}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/25 px-3.5 py-1.5 text-[13px] text-paper/90 transition hover:border-white/30 hover:text-paper disabled:opacity-50 [[data-scheme=light]_&]:border-black/15 [[data-scheme=light]_&]:bg-white/60"
              >
                {resettingLyrics ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                <span>{t('lyrics.resetAuto')}</span>
              </button>
            )}
          </div>
        </div>
      );
    }
    return (
      <div className="flex h-full flex-col">
        <div className="min-h-0 flex-1 overflow-hidden">
          <LyricsPanel
            lines={lines}
            activeIndex={activeLineIndex(lines, pos)}
            emptyText={t('lyrics.unavailable')}
            large
            align={align}
          />
        </div>
        {lyricsToolbar(align)}
      </div>
    );
  };

  // 四层舞台背景：深压的虚化封面 → 克制的双极光团 → 均一暗纱 → 暗角。
  // 干净的关键：环境整体压到近黑，封面色以「黑上的染色」存在，而非中灰泥浆。
  const backdrop = (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{
          backgroundImage: current.cover_url ? `url(${coverSrc(current.cover_url)})` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          filter: 'blur(140px) saturate(1.2) brightness(0.32)',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{
          background: `radial-gradient(52% 58% at 28% 38%, ${glow?.[0] ?? '#3A4A2E'} 0%, transparent 72%)`,
          opacity: 'calc(var(--glow-opacity) * 0.55)',
          filter: 'blur(90px)',
          transition: 'background 600ms ease',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{
          background: `radial-gradient(48% 54% at 74% 66%, ${glow?.[1] ?? '#2E4258'} 0%, transparent 72%)`,
          opacity: 'calc(var(--glow-opacity) * 0.45)',
          filter: 'blur(100px)',
          transition: 'background 600ms ease',
        }}
      />
      {/* 均一暗纱：把封面底与极光团统一压暗，文字对比度的地基 */}
      <div aria-hidden className="pointer-events-none fixed inset-0 bg-black/45" />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(120% 90% at 50% 42%, transparent 50%, rgba(0,0,0,0.5) 100%)',
        }}
      />
    </>
  );

  const personalPauseButton = (
    <button
      type="button"
      title={personalPaused ? t('room.personalResume') : t('room.personalPause')}
      onClick={(e) => {
        e.stopPropagation();
        if (personalPaused) renderer.resumePersonal();
        else renderer.pausePersonal();
        forceTick();
      }}
      className={`grid h-12 w-12 place-items-center rounded-full bg-accent text-on-accent transition-transform hover:scale-105 active:scale-100 ${
        personalPaused ? 'opacity-70' : ''
      }`}
    >
      {personalPaused ? (
        <Play className="ml-0.5 h-5 w-5 fill-current" />
      ) : (
        <Pause className="h-5 w-5 fill-current" />
      )}
    </button>
  );

  // portal 到 body：任何祖先的 transform/filter/动画都不能影响 fixed 覆盖定位。
  // 外层保持无 transform + overflow-hidden：进场动画若留在外层，fill forwards 会
  // 永久保留 transform，使辉光等 fixed 子层变成相对外层定位并计入滚动溢出区
  // （26s/34s 漂移 scale 撑出四面滚动区，玩家看似缓慢向右下伸展）。动画移到内层。
  return createPortal(
    <div
      className={`fixed inset-0 z-50 overflow-hidden ${effectiveChromeVisible ? '' : 'cursor-none'}`}
      role="dialog" aria-modal="true" aria-label={t('room.expand')}
      onPointerMove={wake}
    >
      {/* bg-hall 挂内层：外层无背景，整体（背景+内容）随动画一起下进下出，
          而不是背景先覆盖、内容再滑入 */}
      <div className={`h-full w-full bg-hall ${closing ? 'fullscreen-exit' : 'fullscreen-enter'}`}>
        {backdrop}

      <button
        onClick={closePlayer}
        title={t('room.closePlayer')}
        className={`fixed top-[calc(env(safe-area-inset-top)+1.25rem)] right-[calc(env(safe-area-inset-right)+1.5rem)] z-10 grid h-10 w-10 place-items-center rounded-full text-muted after:absolute after:-inset-1 after:content-[''] hover:text-paper ${chromeFade}`}
      >
        <ChevronDown className="h-4.5 w-4.5" />
      </button>

      {/* 移动端：封面/歌词单视图切换（crossfade，点击互切）。 */}
      <div className="relative mx-auto h-dvh max-w-md px-6 landscape:max-w-2xl lg:hidden">
        <div
          role="button"
          tabIndex={0}
          aria-label={t('room.showLyrics')}
          aria-hidden={view !== 'cover'}
          onClick={() => switchView('lyrics')}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              switchView('lyrics');
            }
          }}
          className={`absolute inset-0 flex flex-col text-center landscape:flex-row landscape:items-center landscape:gap-8 ${
            view === 'cover' ? 'fs-view-enter' : 'fs-view-leave'
          }`}
        >
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
              {current.cover_url ? (
                <img
                  src={originalCoverSrc(current.cover_url)}
                  alt=""
                  onLoad={grabGlow}
                  className="aspect-square w-56 rounded-xl object-cover landscape:w-32 sm:w-64 sm:landscape:w-40"
                  style={{ boxShadow: 'var(--cover-shadow)' }}
                />
              ) : (
                <div className="aspect-square w-56 rounded-xl bg-panel-2 landscape:w-32 sm:w-64 sm:landscape:w-40" />
              )}
            </div>
            <div className="px-2 pb-9 landscape:flex-1 landscape:pb-0 landscape:text-left">
              <h2 className="text-2xl leading-tight font-bold tracking-tight">{current.title}</h2>
              <div className="mt-1 text-[13px] text-muted">
                <ArtistLinks
                  artist={current.artist}
                  contributors={current.contributors}
                  trackRef={current.track_ref}
                  onNavigate={onClose}
                />
                {current.album && <span className="text-faint"> · {current.album}</span>}
              </div>
              <div className="mt-5 px-4 landscape:px-0">
                <div className="h-[3px] overflow-hidden rounded bg-white/15">
                  <div
                    className="progress-glide h-full rounded bg-accent"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-[11.5px] text-muted tabular-nums">
                  <span>{formatMs(pos)}</span>
                  <span>{formatMs(current.duration_ms)}</span>
                </div>
                {personalPaused && (
                  <p className="mt-2 text-[11px] text-faint">{t('room.personalPausedHint')}</p>
                )}
              </div>
              <div className="mt-4 flex items-center justify-center gap-4 landscape:justify-start">
                {personalPauseButton}
                <span onClick={(e) => e.stopPropagation()}>
                  <SimilarButton className="grid h-11 w-11 place-items-center rounded-full border border-white/15 text-muted hover:border-white/35 hover:text-paper" />
                </span>
              </div>
            </div>
          </div>

        <div
          role="button"
          tabIndex={0}
          aria-label={t('room.showCover')}
          aria-hidden={view !== 'lyrics'}
          onClick={() => switchView('cover')}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              switchView('cover');
            }
          }}
          className={`absolute inset-0 overflow-hidden ${
            view === 'lyrics' ? 'fs-view-enter' : everSwitched ? 'fs-view-leave' : 'fs-view-hidden'
          }`}
        >
          <div className="h-full px-2 pt-12 pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
            {lyricsBlock('center')}
          </div>
        </div>
      </div>

      {/* 桌面舞台：左封面/信息（按视口高度定尺寸，静止陈列），右歌词占满余宽 */}
      <div className="relative hidden h-dvh items-center gap-[5vw] px-[7vw] lg:flex">
        <div className="w-[min(30vw,58vh)] flex-none">
          {current.cover_url ? (
            <img
              src={originalCoverSrc(current.cover_url)}
              alt=""
              onLoad={grabGlow}
              className="aspect-square w-full rounded-lg object-cover"
              style={{ boxShadow: 'var(--cover-shadow)' }}
            />
          ) : (
            <div className="aspect-square w-full rounded-lg bg-panel-2" />
          )}

          <h2 className="mt-8 text-[clamp(1.9rem,3.2vw,3.25rem)] leading-[1.02] font-bold tracking-[-0.03em] text-paper">
            {current.title}
          </h2>
          <div className="mt-2.5 text-lg text-muted">
            <ArtistLinks
              artist={current.artist}
              contributors={current.contributors}
              trackRef={current.track_ref}
              onNavigate={onClose}
            />
            {current.album && <span className="text-faint"> · {current.album}</span>}
          </div>
          <div className={`mt-2 text-xs text-faint ${chromeFade}`}>
            {t('room.requestedBy', {
              name: nameOf(current.requested_by, current.requester_name),
              time: formatClock(current.added_at),
            })}
          </div>
          {personalPaused && (
            <p className={`mt-3 text-[11px] text-faint ${chromeFade}`}>
              {t('room.personalPausedHint')}
            </p>
          )}
        </div>

        {/* 右区：歌词（左对齐大字级，占满余宽消灭中部留白） */}
        <div className="h-[86vh] min-w-0 flex-1">{lyricsBlock('left')}</div>
      </div>

      {/* 底部通栏发丝进度线：贯穿视口，白色半透明、不随主题色、不挂数显（桌面） */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 hidden lg:block">
        <div className="h-[2px] w-full bg-white/10">
          <div className="progress-glide h-full bg-white/70" style={{ width: `${pct}%` }} />
        </div>
      </div>
      </div>
      {editable && (
        <LyricsMatchDialog
          open={matchDialogOpen}
          onOpenChange={(nextOpen) => {
            setMatchDialogOpen(nextOpen);
            if (!nextOpen) wake();
          }}
          track={{
            track_ref: current.track_ref,
            title: current.title,
            artist: current.artist,
            duration_ms: current.duration_ms,
          }}
          meta={lyricsMeta}
          onApplied={onLyricsApplied}
        />
      )}
    </div>,
    document.body,
  );
}
