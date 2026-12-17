import { useEffect, useState, type JSX } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ExternalLink, Heart, X } from 'lucide-react';
import { api } from '../../app/session';
import type { Contributor } from '../../protocol/types';
import { ArtistLinks, artistHref, splitArtistNames } from '../artist';
import { coverSrc } from '../cover';
import { useProviders, useRoomState } from '../hooks';
import { LyricsMatchDialog } from '../LyricsMatchDialog';
import { formatLyricsSourceBadge } from '../lyricsHelpers';
import { useShell } from '../shellContext';
import { useToast } from '../toast';
import { useLyrics } from '../useLyrics';

export function NowPlayingPanel() {
  const { t } = useTranslation();
  const state = useRoomState();
  const providers = useProviders();
  const { nameOf, setNowPlayingOpen, setQueueOpen } = useShell();
  const { show, showError } = useToast();
  const [likedRefs, setLikedRefs] = useState<Set<string>>(() => new Set());
  const [lyricsDialogOpen, setLyricsDialogOpen] = useState(false);

  const current = state.playback.current;
  const next = state.queue[0];
  const currentRef = current?.track_ref;
  const { meta: lyricsMeta, applyResult: applyLyricsResult } = useLyrics(currentRef);
  const lyricsEditable = lyricsMeta?.editable === true;

  useEffect(() => {
    setLyricsDialogOpen(false);
  }, [currentRef]);

  useEffect(() => {
    if (!lyricsEditable) setLyricsDialogOpen(false);
  }, [lyricsEditable]);
  const accountTarget = (() => {
    if (!currentRef) return null;
    const separator = currentRef.indexOf(':');
    if (separator <= 0) return null;
    const providerId = currentRef.slice(0, separator);
    const provider = providers?.find((candidate) => candidate.id === providerId);
    if (!provider?.owned) return null;
    const writeCapabilities = provider.capabilities?.account_write ?? [];
    return {
      providerId,
      trackId: currentRef.slice(separator + 1),
      canLike: writeCapabilities.includes('like'),
      canLikeCheck: writeCapabilities.includes('like_check'),
    };
  })();
  const liked = currentRef !== undefined && likedRefs.has(currentRef);

  useEffect(() => {
    if (!currentRef || !accountTarget?.canLikeCheck) return;
    const ref = currentRef;
    let cancelled = false;
    void api
      .likeCheck(accountTarget.providerId, accountTarget.trackId)
      .then((serverLiked) => {
        if (cancelled) return;
        setLikedRefs((refs) => {
          const nextRefs = new Set(refs);
          if (serverLiked) nextRefs.add(ref);
          else nextRefs.delete(ref);
          return nextRefs;
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [accountTarget?.canLikeCheck, accountTarget?.providerId, accountTarget?.trackId, currentRef]);

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-none items-center gap-3 px-4 py-4">
        <p className="min-w-0 flex-1 truncate text-[15px] font-semibold text-paper">
          {t('np.title')}
        </p>
        <button
          type="button"
          title={t('np.close')}
          onClick={() => setNowPlayingOpen(false)}
          className="grid h-8 w-8 flex-none place-items-center rounded-full text-muted transition hover:bg-[var(--hover)] hover:text-paper"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      {current ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5">
          {current.cover_url ? (
            <img
              src={coverSrc(current.cover_url)}
              alt=""
              className="aspect-square w-full rounded-md object-cover"
            />
          ) : (
            <div className="aspect-square w-full rounded-md bg-panel-2" />
          )}

          <section className="mt-5 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-xl font-bold text-paper">{current.title}</h2>
              <p className="truncate text-[14px]">
                <ArtistLinks
                  artist={current.artist}
                  contributors={current.contributors}
                  trackRef={current.track_ref}
                  className="text-muted"
                  linkClassName="transition-colors hover:text-paper"
                />
              </p>
            </div>
            {current.source_url?.startsWith('http') && (
              <a
                href={current.source_url}
                target="_blank"
                rel="noreferrer"
                title={t('np.openSource')}
                aria-label={t('np.openSource')}
                className="grid h-9 w-9 flex-none place-items-center rounded-full text-muted transition hover:bg-[var(--hover)] hover:text-paper"
              >
                <ExternalLink className="h-5 w-5" />
              </a>
            )}
            {accountTarget?.canLike && (
              <button
                type="button"
                title={liked ? t('like.liked') : t('like.like')}
                disabled={liked}
                onClick={() => {
                  void api
                    .likeTrack(accountTarget.providerId, accountTarget.trackId)
                    .then(() => {
                      setLikedRefs((refs) => new Set(refs).add(current.track_ref));
                      show(t('like.likedToast', { title: current.title }));
                    })
                    .catch(showError);
                }}
                className={`grid h-9 w-9 flex-none place-items-center rounded-full transition hover:bg-[var(--hover)] disabled:opacity-100 ${
                  liked ? 'text-accent' : 'text-muted hover:text-paper'
                }`}
              >
                <Heart className={`h-5 w-5 ${liked ? 'fill-current' : ''}`} />
              </button>
            )}
          </section>

          <div className="mt-5 flex items-center justify-between gap-3 text-[13px]">
            <span className="text-muted">{t('np.requester')}</span>
            <span className="min-w-0 truncate font-semibold text-paper">
              {nameOf(current.requested_by, current.requester_name)}
            </span>
          </div>

          {lyricsEditable && (
            <div className="mt-2.5 flex items-center justify-between gap-2 text-[13px]">
              <span className="flex-none text-muted">{t('lyrics.npStatus')}</span>
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate text-paper">
                  {formatLyricsSourceBadge(lyricsMeta, t, 'compact')}
                </span>
                <button
                  type="button"
                  onClick={() => setLyricsDialogOpen(true)}
                  className="flex-none rounded-full border border-hairline px-2.5 py-0.5 text-[12px] text-muted transition hover:border-faint hover:bg-[var(--hover)] hover:text-paper"
                >
                  {t('lyrics.npConfigure')}
                </button>
              </div>
            </div>
          )}

          {next && (
            <section className="mt-6">
              <h3 className="mb-2 text-[15px] font-semibold text-paper">{t('np.next')}</h3>
              <button
                type="button"
                title={t('np.openQueue')}
                onClick={() => setQueueOpen(true)}
                className="flex w-full items-center gap-3 rounded-md bg-panel-2 p-3 text-left transition hover:bg-[var(--hover)]"
              >
                {next.cover_url ? (
                  <img
                    src={coverSrc(next.cover_url)}
                    alt=""
                    className="h-12 w-12 flex-none rounded-md object-cover"
                  />
                ) : (
                  <span className="h-12 w-12 flex-none rounded-md bg-panel" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-paper">{next.title}</span>
                  <span className="block truncate text-[12px] text-muted">
                    {t('np.requestedBy', { name: nameOf(next.requested_by, next.requester_name) })}
                  </span>
                </span>
              </button>
            </section>
          )}

          {current.artist.trim() ? (
            <ArtistSpotlight
              artist={current.artist}
              contributors={current.contributors}
              trackRef={current.track_ref}
            />
          ) : null}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center px-6 pb-16 text-center">
          <p className="text-[14px] leading-6 text-muted">{t('np.empty')}</p>
        </div>
      )}
      {current && lyricsEditable && (
        <LyricsMatchDialog
          open={lyricsDialogOpen}
          onOpenChange={setLyricsDialogOpen}
          track={{
            track_ref: current.track_ref,
            title: current.title,
            artist: current.artist,
            duration_ms: current.duration_ms,
          }}
          meta={lyricsMeta}
          onApplied={applyLyricsResult}
        />
      )}
    </div>
  );
}

/**
 * 关于艺人卡（参照 Spotify About the artist）：上半部头像横幅 +「关于艺人」叠加层，
 * 下半部艺人名链接 + bio 摘要。多艺人字符串（「A/B/C」）先拆分，按序解析，
 * 第一个解出 provider 实体的艺人上卡——整串直接解析大概率撞不到实体，
 * 是头像/详情经常缺失的根因。解析全灭时回退纯色卡 + 首艺人链接（带 track 锚定）。
 */
function ArtistSpotlight(props: {
  artist: string;
  contributors?: Contributor[];
  trackRef: string;
}): JSX.Element | null {
  const { artist, contributors, trackRef } = props;
  const { t } = useTranslation();
  const [profile, setProfile] = useState<{
    name: string;
    avatarUrl?: string;
    bio?: string;
    link: string;
  } | null>(null);

  useEffect(() => {
    let dead = false;
    setProfile(null);
    const names = splitArtistNames(artist, contributors);
    void (async () => {
      for (const name of names) {
        try {
          const result = await api.artistProfile(name, { trackRef });
          if (dead) return;
          if (result.provider && result.entity_id) {
            setProfile({
              name,
              avatarUrl: result.avatar_url,
              bio: result.bio,
              link: artistHref(name, { provider: result.provider, entityId: result.entity_id }),
            });
            return;
          }
        } catch {
          // 该名解析失败：试下一个
        }
      }
    })();
    return () => {
      dead = true;
    };
  }, [artist, contributors, trackRef]);

  const name = profile?.name ?? splitArtistNames(artist, contributors)[0] ?? artist;
  const link = profile?.link ?? artistHref(name, { trackRef });

  return (
    <section className="mt-6 overflow-hidden rounded-md bg-panel-2">
      <div className="relative">
        {profile?.avatarUrl ? (
          <img
            src={coverSrc(profile.avatarUrl)}
            alt={t('artistPage.avatarAlt', { name })}
            className="aspect-[4/3] w-full object-cover"
          />
        ) : (
          <div className="aspect-[4/3] w-full bg-panel" />
        )}
        <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/45 to-transparent" />
        <h3
          className="absolute top-2.5 left-3 text-[13px] font-semibold text-paper"
          style={{ textShadow: '0 1px 8px rgb(0 0 0 / 0.55)' }}
        >
          {t('np.aboutArtist')}
        </h3>
      </div>
      <div className="px-4 py-3">
        <Link
          to={link}
          className="block truncate text-base font-bold text-paper transition hover:text-muted hover:underline"
        >
          {name}
        </Link>
        {profile?.bio && (
          <p className="mt-1.5 line-clamp-3 text-[12px] leading-5 text-muted">{profile.bio}</p>
        )}
      </div>
    </section>
  );
}
