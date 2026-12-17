import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toDataURL } from 'qrcode';
import type {
  CacheOverview,
  LocalMediaInfo,
  LyricsMappingInfo,
  LyricsMappingMode,
  LyricsMappingsResult,
  ProviderInfo,
} from '../../api/types';
import { api } from '../../app/session';
import { formatBytes, formatDateTime, formatMs } from '../format';
import { ConfirmDialog, Dialog, Select } from '../primitives';
import { useToast } from '../toast';

const inputClass =
  'w-full bg-panel border border-hairline rounded-md px-3 py-2 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none';
const primaryButtonClass =
  'rounded-full bg-accent px-4 py-1.5 text-[13px] font-medium text-on-accent hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40';
const secondaryButtonClass =
  'rounded-full border border-hairline px-4 py-1.5 text-[13px] text-muted hover:border-faint hover:text-paper disabled:cursor-not-allowed disabled:opacity-40';
const credentialStatusKeys: Record<string, string> = {
  ok: 'admin.media.credentialStatusOk',
  invalid: 'admin.media.credentialStatusInvalid',
  unset: 'admin.media.credentialStatusUnset',
};
const downloadStatusKeys: Record<string, string> = {
  downloading: 'admin.media.downloadStatusDownloading',
  ok: 'admin.media.downloadStatusOk',
  failed: 'admin.media.downloadStatusFailed',
};
const qrStatusKeys: Record<string, string> = {
  waiting: 'admin.media.qrWaiting',
  scanned: 'admin.media.qrScanned',
  ok: 'admin.media.qrOk',
  expired: 'admin.media.qrExpired',
  error: 'admin.media.qrError',
};

export default function MediaAdmin() {
  const { t } = useTranslation();
  const { show, showError } = useToast();
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null);
  const [cache, setCache] = useState<CacheOverview | null>(null);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [media, setMedia] = useState<LocalMediaInfo[] | null>(null);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LocalMediaInfo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [mediaExpanded, setMediaExpanded] = useState(false);
  const [pruneOpen, setPruneOpen] = useState(false);
  const [pruneDays, setPruneDays] = useState('7');
  const [pruneBusy, setPruneBusy] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const uploadInput = useRef<HTMLInputElement>(null);
  const [credentialProvider, setCredentialProvider] = useState<string | null>(null);
  const [credentialPayload, setCredentialPayload] = useState('');
  const [credentialBusy, setCredentialBusy] = useState(false);
  const [evictingRefs, setEvictingRefs] = useState<Set<string>>(() => new Set());
  const [qrProvider, setQrProvider] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrStatus, setQrStatus] = useState('waiting');
  const [qrStarting, setQrStarting] = useState(false);
  const qrInterval = useRef(0);
  const qrGeneration = useRef(0);

  const loadProviders = useCallback(async () => {
    try {
      setProviders(await api.listProviders());
    } catch (error: unknown) {
      setProviders([]);
      showError(error);
    }
  }, [showError]);

  const loadCache = useCallback(async () => {
    setCacheBusy(true);
    try {
      setCache(await api.listCache());
    } catch (error: unknown) {
      setCache({ entries: [], downloads: [], history: [], total_bytes: 0, max_bytes: 0 });
      showError(error);
    } finally {
      setCacheBusy(false);
    }
  }, [showError]);

  const loadMedia = useCallback(async () => {
    setMediaBusy(true);
    try {
      setMedia(await api.listMedia());
    } catch (error: unknown) {
      setMedia([]);
      showError(error);
    } finally {
      setMediaBusy(false);
    }
  }, [showError]);

  useEffect(() => {
    void loadProviders();
    void loadCache();
    void loadMedia();
    return () => {
      qrGeneration.current += 1;
      clearInterval(qrInterval.current);
    };
  }, [loadCache, loadProviders, loadMedia]);

  const runPrune = async () => {
    const days = Math.max(0, Math.floor(Number(pruneDays) || 0));
    if (pruneBusy) return;
    setPruneBusy(true);
    try {
      const result = await api.pruneCache(days);
      show(t('admin.media.prunedToast', { count: result.evicted, freed: formatBytes(result.freed_bytes) }));
      setPruneOpen(false);
      await loadCache();
    } catch (error: unknown) {
      showError(error);
    } finally {
      setPruneBusy(false);
    }
  };

  const confirmDeleteMedia = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api.deleteMedia(deleteTarget.track_ref);
      show(t('admin.media.deletedToast', { title: deleteTarget.title }));
      setDeleteTarget(null);
      await loadMedia();
    } catch (error: unknown) {
      showError(error);
    } finally {
      setDeleting(false);
    }
  };

  const upload = async () => {
    if (!uploadFile || uploadBusy) return;
    setUploadBusy(true);
    try {
      const track = await api.uploadMedia(uploadFile, {
        title: uploadTitle.trim() || undefined,
        artist: uploadArtist.trim() || undefined,
      });
      show(t('admin.media.uploaded', { title: track.title }));
      setUploadFile(null);
      setUploadTitle('');
      setUploadArtist('');
      if (uploadInput.current) uploadInput.current.value = '';
      await loadCache();
      await loadMedia();
    } catch (error: unknown) {
      showError(error);
    } finally {
      setUploadBusy(false);
    }
  };

  const saveCredential = async () => {
    if (!credentialProvider || !credentialPayload.trim() || credentialBusy) return;
    setCredentialBusy(true);
    try {
      await api.setCredential(credentialProvider, credentialPayload.trim());
      show(t('admin.media.credentialSaved', { provider: credentialProvider }));
      setCredentialProvider(null);
      setCredentialPayload('');
      await loadProviders();
    } catch (error: unknown) {
      showError(error);
    } finally {
      setCredentialBusy(false);
    }
  };

  const startQrLogin = async (providerId: string) => {
    const generation = qrGeneration.current + 1;
    qrGeneration.current = generation;
    clearInterval(qrInterval.current);
    qrInterval.current = 0;
    setQrProvider(providerId);
    setQrDataUrl('');
    setQrStatus('waiting');
    setQrStarting(true);
    try {
      const session = await api.qrLoginStart(providerId);
      const dataUrl = await toDataURL(session.qr_content, {
        width: 264,
        margin: 2,
        color: { dark: '#111111', light: '#ffffff' },
      });
      if (qrGeneration.current !== generation) return;
      setQrDataUrl(dataUrl);
      setQrStarting(false);
      let polling = false;
      const poll = async () => {
        if (polling || qrGeneration.current !== generation) return;
        polling = true;
        try {
          const result = await api.qrLoginPoll(providerId, session.key);
          if (qrGeneration.current !== generation) return;
          setQrStatus(result.status);
          if (result.status === 'ok' || result.status === 'expired') {
            clearInterval(qrInterval.current);
            qrInterval.current = 0;
            if (result.status === 'ok') {
              show(t('admin.media.qrSuccess', { provider: providerId }));
              await loadProviders();
            }
          }
        } catch (error: unknown) {
          if (qrGeneration.current !== generation) return;
          clearInterval(qrInterval.current);
          qrInterval.current = 0;
          setQrStatus('error');
          showError(error);
        } finally {
          polling = false;
        }
      };
      qrInterval.current = window.setInterval(() => void poll(), 2000);
    } catch (error: unknown) {
      if (qrGeneration.current !== generation) return;
      setQrStarting(false);
      setQrStatus('error');
      showError(error);
    }
  };

  const closeQrDialog = () => {
    qrGeneration.current += 1;
    clearInterval(qrInterval.current);
    qrInterval.current = 0;
    setQrProvider(null);
    setQrDataUrl('');
    setQrStatus('waiting');
    setQrStarting(false);
  };

  const evict = async (trackRef: string) => {
    if (evictingRefs.has(trackRef)) return;
    setEvictingRefs((current) => new Set(current).add(trackRef));
    try {
      await api.evictCache(trackRef);
      show(t('admin.media.cacheEvicted'));
      await loadCache();
    } catch (error: unknown) {
      showError(error);
    } finally {
      setEvictingRefs((current) => {
        const next = new Set(current);
        next.delete(trackRef);
        return next;
      });
    }
  };

  return (
    <div className="grid gap-7">

      <section>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold">{t('admin.media.libraryHeading')}</h2>
          </div>
          <button type="button" onClick={() => void loadMedia()} disabled={mediaBusy} className={secondaryButtonClass}>
            {mediaBusy ? t('admin.common.working') : t('admin.common.refresh')}
          </button>
        </div>
        <div className="mb-5 rounded-md border border-hairline bg-panel p-5">
          <div className="mb-4">
            <h3 className="font-display text-xl font-semibold">{t('admin.media.uploadHeading')}</h3>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void upload();
            }}
            className="grid gap-3 md:grid-cols-[minmax(180px,1.2fr)_1fr_1fr_auto] md:items-end"
          >
            <label className="text-xs text-muted">
              {t('admin.media.fileLabel')}
              <input
                ref={uploadInput}
                type="file"
                accept="audio/*"
                onChange={(event) => setUploadFile(event.target.files?.[0] ?? null)}
                className="mt-1.5 block w-full text-xs text-muted file:mr-3 file:rounded-full file:border file:border-hairline file:bg-panel-2 file:px-3 file:py-1.5 file:text-xs file:text-paper"
                required
              />
            </label>
            <label className="text-xs text-muted">
              {t('admin.media.titleLabel')}
              <input
                value={uploadTitle}
                onChange={(event) => setUploadTitle(event.target.value)}
                placeholder={t('admin.media.titlePlaceholder')}
                className={`${inputClass} mt-1.5`}
              />
            </label>
            <label className="text-xs text-muted">
              {t('admin.media.artistLabel')}
              <input
                value={uploadArtist}
                onChange={(event) => setUploadArtist(event.target.value)}
                placeholder={t('admin.media.artistPlaceholder')}
                className={`${inputClass} mt-1.5`}
              />
            </label>
            <button type="submit" disabled={!uploadFile || uploadBusy} className={primaryButtonClass}>
              {uploadBusy ? t('admin.media.uploading') : t('admin.media.upload')}
            </button>
          </form>
        </div>
        {media === null ? (
          <p className="py-6 text-center text-sm text-faint">{t('common.loading')}</p>
        ) : media.length === 0 ? (
          <p className="py-6 text-center text-sm text-faint">{t('admin.media.libraryEmpty')}</p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-hairline bg-panel">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-hairline text-xs text-faint">
                  <th className="px-3 py-2 font-medium">{t('admin.media.colTitle')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.colArtist')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.durationLabel')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.sizeLabel')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.uploadedByLabel')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.createdAtLabel')}</th>
                  <th className="px-3 py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {(mediaExpanded ? media : media.slice(0, 10)).map((item) => (
                  <tr key={item.track_ref} className="border-b border-hairline last:border-b-0 hover:bg-panel-2">
                    <td className="max-w-[220px] truncate px-3 py-2.5">{item.title}</td>
                    <td className="max-w-[160px] truncate px-3 py-2.5 text-muted">{item.artist || t('admin.common.none')}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-muted">{formatMs(item.duration_ms)}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-muted">{formatBytes(item.size_bytes)}</td>
                    <td className="max-w-[120px] truncate px-3 py-2.5 font-mono text-xs text-muted">{item.uploaded_by}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-muted">{formatDateTime(item.created_at)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        className="text-xs text-muted hover:text-[#D05A4E]"
                      >
                        {t('admin.media.deleteAction')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!mediaExpanded && media.length > 10 && (
              <button
                type="button"
                onClick={() => setMediaExpanded(true)}
                className="w-full border-t border-hairline py-2.5 text-xs text-accent"
              >
                {t('admin.media.showAllCount', { count: media.length })}
              </button>
            )}
          </div>
        )}
      </section>

      <section>
        <div className="mb-4">
          <h2 className="font-display text-xl font-semibold">{t('admin.media.providersHeading')}</h2>
        </div>
        {providers === null ? (
          <p className="py-6 text-center text-sm text-faint">{t('common.loading')}</p>
        ) : providers.length === 0 ? (
          <p className="rounded-md border border-dashed border-hairline bg-panel px-4 py-8 text-center text-sm text-faint">
            {t('admin.media.providersEmpty')}
          </p>
        ) : (
          <div className="grid gap-2">
            {providers.map((provider) => {
              const statusKey =
                credentialStatusKeys[provider.credential_status ?? ''] ?? 'admin.media.credentialStatusUnavailable';
              return (
                <div
                  key={provider.id}
                  className="flex flex-wrap items-center gap-3 rounded-md border border-hairline bg-panel px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-sm font-medium">{provider.id}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                      <span>{t(statusKey)}</span>
                      {provider.owned && provider.account && (
                        <>
                          {provider.account.avatar && (
                            <img
                              src={provider.account.avatar}
                              alt=""
                              className="h-6 w-6 flex-none rounded object-cover"
                            />
                          )}
                          {provider.account.name && (
                            <span className="min-w-0 truncate text-sm text-muted">{provider.account.name}</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {provider.credential_status !== undefined && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setCredentialPayload('');
                          setCredentialProvider(provider.id);
                        }}
                        className={secondaryButtonClass}
                      >
                        {t('admin.media.updateCredential')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void startQrLogin(provider.id)}
                        className={secondaryButtonClass}
                      >
                        {t('admin.media.qrLogin')}
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold">{t('admin.media.cacheHeading')}</h2>
            {cache && (
              <p className="mt-1 font-mono text-xs text-faint tabular-nums">
                {t('admin.media.cacheTotal', {
                  used: formatBytes(cache.total_bytes),
                  max: formatBytes(cache.max_bytes),
                })}
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setPruneOpen(true)} className={secondaryButtonClass}>
              {t('admin.media.pruneAction')}
            </button>
            <button type="button" onClick={() => void loadCache()} disabled={cacheBusy} className={secondaryButtonClass}>
              {cacheBusy ? t('admin.common.working') : t('admin.common.refresh')}
            </button>
          </div>
        </div>

        {cache === null ? (
          <p className="py-8 text-center text-sm text-faint">{t('common.loading')}</p>
        ) : (
          <div className="grid gap-5">
            <CacheEntries
              cache={cache}
              evictingRefs={evictingRefs}
              onEvict={(trackRef) => void evict(trackRef)}
            />
            <CacheDownloads cache={cache} />
            <CacheHistory cache={cache} />
          </div>
        )}
      </section>

      <LyricsMappingsSection />

      <Dialog
        open={credentialProvider !== null}
        onOpenChange={(open) => {
          if (!open) {
            setCredentialProvider(null);
            setCredentialPayload('');
          }
        }}
        title={t('admin.media.credentialDialogTitle', { provider: credentialProvider ?? '' })}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void saveCredential();
          }}
        >
          <label className="block text-xs text-muted" htmlFor="admin-credential-payload">
            {t('admin.media.credentialPayloadLabel')}
          </label>
          <textarea
            id="admin-credential-payload"
            value={credentialPayload}
            onChange={(event) => setCredentialPayload(event.target.value)}
            placeholder={t('admin.media.credentialPayloadPlaceholder')}
            rows={5}
            className={`${inputClass} mt-1.5 resize-y font-mono`}
            required
          />
          <p className="mt-2 text-xs text-faint">{t('admin.media.credentialNote')}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setCredentialProvider(null);
                setCredentialPayload('');
              }}
              className={secondaryButtonClass}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={!credentialPayload.trim() || credentialBusy}
              className={primaryButtonClass}
            >
              {credentialBusy ? t('admin.common.working') : t('admin.media.saveCredential')}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={qrProvider !== null}
        onOpenChange={(open) => {
          if (!open) closeQrDialog();
        }}
        title={t('admin.media.qrDialogTitle', { provider: qrProvider ?? '' })}
      >
        <div className="text-center">
          {qrStarting ? (
            <div className="grid min-h-64 place-items-center rounded-md border border-hairline bg-white text-sm text-[#555]">
              {t('admin.media.qrStarting')}
            </div>
          ) : qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={t('admin.media.qrCodeAlt', { provider: qrProvider ?? '' })}
              className="mx-auto w-64 rounded-md border border-hairline bg-white"
            />
          ) : (
            <div className="grid min-h-64 place-items-center rounded-md border border-hairline bg-panel text-sm text-faint">
              {t(qrStatusKeys[qrStatus] ?? qrStatusKeys.error)}
            </div>
          )}
          <p
            className={`mt-4 text-sm ${
              qrStatus === 'ok' ? 'text-accent' : qrStatus === 'expired' || qrStatus === 'error' ? 'text-[#D05A4E]' : 'text-muted'
            }`}
          >
            {qrStarting ? t('admin.media.qrStarting') : t(qrStatusKeys[qrStatus] ?? qrStatusKeys.error)}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            {(qrStatus === 'expired' || qrStatus === 'error') && qrProvider && (
              <button type="button" onClick={() => void startQrLogin(qrProvider)} className={primaryButtonClass}>
                {t('admin.media.qrRestart')}
              </button>
            )}
            <button type="button" onClick={closeQrDialog} className={secondaryButtonClass}>
              {t('admin.common.close')}
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={pruneOpen}
        onOpenChange={setPruneOpen}
        title={t('admin.media.pruneTitle')}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void runPrune();
          }}
        >
          <label className="block text-xs text-muted">
            {t('admin.media.pruneDaysLabel')}
            <input
              type="number"
              min="0"
              step="1"
              value={pruneDays}
              onChange={(event) => setPruneDays(event.target.value)}
              className={`${inputClass} mt-1.5`}
              required
            />
          </label>
          <p className="mt-2 text-xs text-faint">{t('admin.media.pruneNote')}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setPruneOpen(false)} className={secondaryButtonClass}>
              {t('common.cancel')}
            </button>
            <button type="submit" disabled={pruneBusy} className={primaryButtonClass}>
              {pruneBusy ? t('admin.common.working') : t('admin.media.pruneConfirm')}
            </button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={t('admin.media.deleteTitle')}
        description={deleteTarget ? t('admin.media.deleteConfirm', { title: deleteTarget.title }) : undefined}
        confirmText={deleting ? t('admin.common.working') : t('admin.media.deleteAction')}
        cancelText={t('common.cancel')}
        danger
        onConfirm={() => void confirmDeleteMedia()}
      />
    </div>
  );
}

function CacheEntries({
  cache,
  evictingRefs,
  onEvict,
}: {
  cache: CacheOverview;
  evictingRefs: Set<string>;
  onEvict: (trackRef: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const visibleEntries = expanded ? cache.entries : cache.entries.slice(0, 10);
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{t('admin.media.cacheEntriesHeading')}</h3>
      {cache.entries.length === 0 ? (
        <p className="rounded-md border border-dashed border-hairline bg-panel px-4 py-6 text-center text-xs text-faint">
          {t('admin.media.cacheEntriesEmpty')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-hairline bg-panel">
          <table className="w-full min-w-[700px] border-collapse text-left text-xs">
            <thead className="bg-panel-2 text-[10px] uppercase tracking-[0.08em] text-faint">
              <tr>
                <th className="px-3 py-2 font-medium">{t('admin.media.trackRef')}</th>
                <th className="px-3 py-2 font-medium">{t('admin.media.size')}</th>
                <th className="px-3 py-2 font-medium">{t('admin.media.bitrate')}</th>
                <th className="px-3 py-2 font-medium">{t('admin.media.lastAccess')}</th>
                <th className="px-3 py-2 text-right font-medium">{t('admin.playlist.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {visibleEntries.map((entry) => (
                <tr key={entry.track_ref} className="border-t border-hairline">
                  <td className="max-w-[300px] truncate px-3 py-2.5 font-mono">{entry.track_ref}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-muted">
                    {formatBytes(entry.size_bytes)}
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-muted">
                    {t('admin.media.bitrateValue', { value: entry.bitrate_kbps })}
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-muted">
                    {formatDateTime(entry.last_accessed_at)}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onEvict(entry.track_ref)}
                      disabled={evictingRefs.has(entry.track_ref)}
                      className="text-xs text-[#D05A4E] hover:brightness-110 disabled:opacity-40"
                    >
                      {evictingRefs.has(entry.track_ref)
                        ? t('admin.common.working')
                        : t('admin.media.evictCache')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!expanded && cache.entries.length > 10 && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="w-full border-t border-hairline py-2.5 text-xs text-accent"
            >
              {t('admin.media.showAllCount', { count: cache.entries.length })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CacheDownloads({ cache }: { cache: CacheOverview }) {
  const { t } = useTranslation();
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{t('admin.media.downloadsHeading')}</h3>
      {cache.downloads.length === 0 ? (
        <p className="rounded-md border border-dashed border-hairline bg-panel px-4 py-6 text-center text-xs text-faint">
          {t('admin.media.downloadsEmpty')}
        </p>
      ) : (
        <div className="grid gap-2">
          {cache.downloads.map((download) => {
            const progress =
              download.total_bytes > 0
                ? Math.min(100, Math.max(0, (download.fetched_bytes / download.total_bytes) * 100))
                : 0;
            return (
              <div key={`${download.track_ref}:${download.started_at}`} className="rounded-md border border-hairline bg-panel p-3">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <span className="min-w-0 truncate font-mono">{download.track_ref}</span>
                  <span className="shrink-0 font-mono tabular-nums text-muted">
                    {formatBytes(download.fetched_bytes)} / {formatBytes(download.total_bytes)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--rail)]">
                  <div className="h-full bg-accent transition-[width]" style={{ width: `${progress}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CacheHistory({ cache }: { cache: CacheOverview }) {
  const { t } = useTranslation();
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{t('admin.media.historyHeading')}</h3>
      {cache.history.length === 0 ? (
        <p className="rounded-md border border-dashed border-hairline bg-panel px-4 py-6 text-center text-xs text-faint">
          {t('admin.media.historyEmpty')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-hairline bg-panel">
          <table className="w-full min-w-[620px] border-collapse text-left text-xs">
            <thead className="bg-panel-2 text-[10px] uppercase tracking-[0.08em] text-faint">
              <tr>
                <th className="px-3 py-2 font-medium">{t('admin.media.trackRef')}</th>
                <th className="px-3 py-2 font-medium">{t('admin.media.status')}</th>
                <th className="px-3 py-2 font-medium">{t('admin.media.size')}</th>
                <th className="px-3 py-2 font-medium">{t('admin.media.finishedAt')}</th>
              </tr>
            </thead>
            <tbody>
              {cache.history.map((download) => (
                <tr key={`${download.track_ref}:${download.started_at}`} className="border-t border-hairline">
                  <td className="max-w-[300px] truncate px-3 py-2.5 font-mono">{download.track_ref}</td>
                  <td className="px-3 py-2.5 text-muted">
                    {t(downloadStatusKeys[download.status] ?? 'admin.media.downloadStatusUnknown')}
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-muted">
                    {formatBytes(download.fetched_bytes)}
                  </td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-muted">
                    {formatDateTime(download.finished_at ?? download.started_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const LYRICS_PAGE_SIZE = 30;
/** radix Select 不接受空串作为选项值，用哨兵值代表「全部」，调 API 前换回 ''。 */
const ALL_LYRICS_MODES = 'all';

const lyricsModeKeys: Record<LyricsMappingMode, string> = {
  auto: 'admin.media.lyricsModeAuto',
  manual: 'admin.media.lyricsModeManual',
  custom: 'admin.media.lyricsModeCustom',
  none: 'admin.media.lyricsModeNone',
  miss: 'admin.media.lyricsModeMiss',
};

const lyricsModeBadgeClass: Record<LyricsMappingMode, string> = {
  auto: 'border-[#71B99A]/45 bg-[#71B99A]/12 text-[#71B99A]',
  manual: 'border-accent-line bg-accent-soft text-accent',
  custom: 'border-[#8D84F6]/45 bg-[#8D84F6]/12 text-[#8D84F6]',
  none: 'border-hairline bg-panel-2 text-muted',
  miss: 'border-[#D7A94A]/45 bg-[#D7A94A]/12 text-[#D7A94A]',
};

/** 毫秒偏移 → "+1.5s" / "-0.5s" / "0s" */
function formatOffsetMs(ms: number): string {
  if (!Number.isFinite(ms) || ms === 0) return '0s';
  const seconds = ms / 1000;
  const formatted = Number(seconds.toFixed(3)).toString();
  return `${seconds > 0 ? '+' : ''}${formatted}s`;
}

function resolveMatchedProvider(row: LyricsMappingInfo): string {
  if (row.matched_provider) return row.matched_provider;
  if (!row.matched_track_ref) return '';
  const idx = row.matched_track_ref.indexOf(':');
  return idx > 0 ? row.matched_track_ref.slice(0, idx) : '';
}

function LyricsMappingsSection() {
  const { t } = useTranslation();
  const { show, showError } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<LyricsMappingMode | ''>('');
  const [offset, setOffset] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<LyricsMappingsResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<LyricsMappingInfo | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const requestGen = useRef(0);

  useEffect(() => {
    const generation = ++requestGen.current;
    setBusy(true);
    void (async () => {
      try {
        const data = await api.listLyricsMappings({
          q: appliedQuery || undefined,
          mode: modeFilter || undefined,
          limit: LYRICS_PAGE_SIZE,
          offset,
        });
        if (requestGen.current !== generation) return;
        if (data.mappings.length === 0 && data.total > 0 && offset > 0) {
          const effectiveLimit = data.limit > 0 ? data.limit : LYRICS_PAGE_SIZE;
          const lastPageOffset = Math.floor((data.total - 1) / effectiveLimit) * effectiveLimit;
          if (lastPageOffset !== offset) {
            setOffset(lastPageOffset);
            return;
          }
        }
        setResult(data);
      } catch (error: unknown) {
        if (requestGen.current !== generation) return;
        setResult((current) => current ?? { mappings: [], total: 0, limit: LYRICS_PAGE_SIZE, offset: 0 });
        showError(error);
      } finally {
        if (requestGen.current === generation) {
          setBusy(false);
        }
      }
    })();
    return () => {
      requestGen.current += 1;
    };
  }, [appliedQuery, modeFilter, offset, reloadKey, showError]);

  const handleSearchSubmit = () => {
    const trimmed = searchInput.trim();
    if (trimmed === appliedQuery && offset === 0) {
      setReloadKey((key) => key + 1);
    } else {
      setAppliedQuery(trimmed);
      setOffset(0);
    }
  };

  const handleClearSearch = () => {
    setSearchInput('');
    if (appliedQuery !== '' || offset !== 0) {
      setAppliedQuery('');
      setOffset(0);
    }
  };

  const handleModeChange = (value: string) => {
    const nextMode: LyricsMappingMode | '' =
      value === ALL_LYRICS_MODES ? '' : (value as LyricsMappingMode);
    setModeFilter(nextMode);
    setOffset(0);
  };

  const confirmDelete = async () => {
    const target = deleteTarget;
    if (!target || deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await api.deleteLyricsMapping(target.source_track_ref);
      const displayTitle = target.source_title || target.source_track_ref;
      show(t('admin.media.lyricsDeletedToast', { title: displayTitle }));
      setDeleteTarget(null);
      if (result && result.mappings.length <= 1 && offset > 0) {
        const effectiveLimit = result.limit > 0 ? result.limit : LYRICS_PAGE_SIZE;
        setOffset(Math.max(0, offset - effectiveLimit));
      } else {
        setReloadKey((key) => key + 1);
      }
    } catch (error: unknown) {
      showError(error);
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
  };

  const modeOptions = [
    { value: ALL_LYRICS_MODES, label: t('admin.media.lyricsFilterAll') },
    { value: 'auto', label: t('admin.media.lyricsModeAuto') },
    { value: 'manual', label: t('admin.media.lyricsModeManual') },
    { value: 'custom', label: t('admin.media.lyricsModeCustom') },
    { value: 'none', label: t('admin.media.lyricsModeNone') },
    { value: 'miss', label: t('admin.media.lyricsModeMiss') },
  ];

  const hasFilters = appliedQuery !== '' || modeFilter !== '';
  const effectiveLimit = result && result.limit > 0 ? result.limit : LYRICS_PAGE_SIZE;
  const total = result?.total ?? 0;
  const currentOffset = result?.offset ?? offset;
  const totalPages = Math.max(1, Math.ceil(total / effectiveLimit));
  const currentPage = Math.min(totalPages, Math.floor(currentOffset / effectiveLimit) + 1);
  const hasPrev = currentOffset > 0;
  const hasNext = result ? currentOffset + result.mappings.length < total : false;
  const rangeFrom = total > 0 ? currentOffset + 1 : 0;
  const rangeTo = result ? currentOffset + result.mappings.length : 0;
  const deleteDisplayTitle = deleteTarget ? deleteTarget.source_title || deleteTarget.source_track_ref : '';

  return (
    <section>
      <div className="mb-4 flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">{t('admin.media.lyricsTitle')}</h2>
          {result !== null && (
            <p className="mt-1 font-mono text-xs text-faint tabular-nums">
              {t('admin.media.lyricsCount', { count: result.total })}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setReloadKey((key) => key + 1)}
          disabled={busy}
          className={secondaryButtonClass}
        >
          {busy ? t('admin.common.working') : t('admin.media.lyricsRefresh')}
        </button>
      </div>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSearchSubmit();
        }}
        className="mb-3 flex flex-wrap items-center gap-2"
      >
        <div className="min-w-[220px] flex-1">
          <input
            type="text"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder={t('admin.media.lyricsSearchPlaceholder')}
            aria-label={t('admin.media.lyricsSearchPlaceholder')}
            className={inputClass}
          />
        </div>
        <Select
          value={modeFilter === '' ? ALL_LYRICS_MODES : modeFilter}
          onValueChange={handleModeChange}
          options={modeOptions}
          ariaLabel={t('admin.media.lyricsFilterAriaLabel')}
          className="h-[37px] min-w-[144px] bg-panel"
        />
        <button type="submit" disabled={busy} className={primaryButtonClass}>
          {t('lyrics.searchAction')}
        </button>
        {(searchInput !== '' || appliedQuery !== '') && (
          <button type="button" onClick={handleClearSearch} disabled={busy} className={secondaryButtonClass}>
            {t('admin.media.lyricsClearSearch')}
          </button>
        )}
      </form>

      {result === null ? (
        <p className="py-8 text-center text-sm text-faint">{t('common.loading')}</p>
      ) : result.mappings.length === 0 ? (
        <p className="rounded-md border border-dashed border-hairline bg-panel px-4 py-8 text-center text-sm text-faint">
          {hasFilters ? t('admin.media.lyricsEmptyFiltered') : t('admin.media.lyricsEmpty')}
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border border-hairline bg-panel">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-xs">
              <thead className="bg-panel-2 text-[10px] uppercase tracking-[0.08em] text-faint">
                <tr>
                  <th className="px-3 py-2 font-medium">{t('admin.media.lyricsColSource')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.lyricsColMode')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.lyricsColTarget')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.lyricsColOffset')}</th>
                  <th className="px-3 py-2 font-medium">{t('admin.media.lyricsColUpdated')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('admin.playlist.actions')}</th>
                </tr>
              </thead>
              <tbody className={busy ? 'opacity-60 transition-opacity' : undefined}>
                {result.mappings.map((row) => {
                  const sourceTitle = row.source_title || row.source_track_ref;
                  const matchedProvider = resolveMatchedProvider(row);
                  const modeKey = lyricsModeKeys[row.mode];
                  const modeBadgeClass = lyricsModeBadgeClass[row.mode] ?? 'border-hairline bg-panel-2 text-muted';
                  const isRowDeleting = deleting && deleteTarget?.source_track_ref === row.source_track_ref;
                  return (
                    <tr
                      key={row.source_track_ref}
                      className="border-t border-hairline align-top hover:bg-panel-2"
                    >
                      <td className="max-w-[240px] px-3 py-2.5">
                        <div className="truncate text-[13px] font-medium text-paper" title={sourceTitle}>
                          {sourceTitle}
                        </div>
                        {row.source_artist && (
                          <div className="mt-0.5 truncate text-xs text-muted" title={row.source_artist}>
                            {row.source_artist}
                          </div>
                        )}
                        <div
                          className="mt-0.5 truncate font-mono text-[11px] text-faint"
                          title={row.source_track_ref}
                        >
                          {row.source_track_ref}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${modeBadgeClass}`}
                        >
                          {modeKey ? t(modeKey) : row.mode}
                        </span>
                      </td>
                      <td className="max-w-[280px] px-3 py-2.5">
                        {row.matched_track_ref ? (
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {matchedProvider && (
                                <span className="inline-flex items-center rounded bg-panel-2 px-1.5 py-0.5 text-[11px] text-muted">
                                  {t(`lyrics.providers.${matchedProvider}`, {
                                    defaultValue: matchedProvider,
                                  })}
                                </span>
                              )}
                              {row.matched_title && (
                                <span
                                  className="min-w-0 truncate text-[13px] text-paper"
                                  title={row.matched_title}
                                >
                                  {row.matched_title}
                                </span>
                              )}
                              {row.has_tlrc && (
                                <span className="inline-flex shrink-0 items-center rounded-full border border-hairline bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">
                                  {t('lyrics.hasTranslation')}
                                </span>
                              )}
                            </div>
                            {row.matched_artist && (
                              <div className="mt-0.5 truncate text-xs text-muted" title={row.matched_artist}>
                                {row.matched_artist}
                              </div>
                            )}
                            <div
                              className="mt-0.5 truncate font-mono text-[11px] text-faint"
                              title={row.matched_track_ref}
                            >
                              {row.matched_track_ref}
                            </div>
                          </div>
                        ) : row.mode === 'custom' ? (
                          <div className="flex flex-wrap items-center gap-1.5 text-muted">
                            <span>{t('admin.media.lyricsModeCustom')}</span>
                            {row.has_tlrc && (
                              <span className="inline-flex shrink-0 items-center rounded-full border border-hairline bg-panel-2 px-1.5 py-0.5 text-[10px] text-muted">
                                {t('lyrics.hasTranslation')}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-faint">{t('admin.common.none')}</span>
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-3 py-2.5 font-mono tabular-nums ${
                          row.offset_ms !== 0 ? 'text-paper' : 'text-faint'
                        }`}
                      >
                        {formatOffsetMs(row.offset_ms)}
                      </td>
                      <td className="max-w-[160px] whitespace-nowrap px-3 py-2.5">
                        <div className="font-mono tabular-nums text-muted">
                          {row.updated_at > 0 ? formatDateTime(row.updated_at) : t('admin.common.none')}
                        </div>
                        {row.updated_by && (
                          <div
                            className="mt-0.5 truncate font-mono text-[11px] text-faint"
                            title={row.updated_by}
                          >
                            {row.updated_by}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(row)}
                          disabled={isRowDeleting}
                          className="text-xs text-[#D05A4E] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isRowDeleting ? t('admin.common.working') : t('admin.media.lyricsDelete')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {(totalPages > 1 || hasPrev || hasNext) && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-3 py-2.5 text-xs text-muted">
              <span className="font-mono tabular-nums text-faint">
                {t('admin.media.lyricsPageRange', { from: rangeFrom, to: rangeTo, total })}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOffset(Math.max(0, currentOffset - effectiveLimit))}
                  disabled={!hasPrev || busy}
                  className={secondaryButtonClass}
                >
                  {t('admin.media.lyricsPrevPage')}
                </button>
                <span className="font-mono tabular-nums text-faint">
                  {t('admin.media.lyricsPageInfo', { page: currentPage, totalPages })}
                </span>
                <button
                  type="button"
                  onClick={() => setOffset(currentOffset + effectiveLimit)}
                  disabled={!hasNext || busy}
                  className={secondaryButtonClass}
                >
                  {t('admin.media.lyricsNextPage')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) setDeleteTarget(null);
        }}
        title={t('admin.media.lyricsDeleteTitle')}
        description={
          deleteTarget ? t('admin.media.lyricsDeleteDesc', { title: deleteDisplayTitle }) : undefined
        }
        confirmText={deleting ? t('admin.common.working') : t('admin.media.lyricsDelete')}
        cancelText={t('common.cancel')}
        danger
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
