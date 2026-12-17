import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LyricsMeta, LyricsResult } from '../api/types';
import { api, roomStore } from '../app/session';
import { parseLrc, type LyricLine } from '../player/lyrics';

export interface UseLyricsState {
  lines: LyricLine[] | null;
  meta: LyricsMeta | null;
  loading: boolean;
  refresh: () => void;
  applyResult: (res: LyricsResult | null) => void;
}

/** 将服务端 LyricsResult（或旧服务端 501 的 null）归一为歌词行与元信息。 */
export function extractLyricsState(res: LyricsResult | null): {
  lines: LyricLine[];
  meta: LyricsMeta | null;
} {
  if (!res) {
    return { lines: [], meta: null };
  }
  const meta = res.meta ?? null;
  if (res.type === 'lrc') {
    return { lines: parseLrc(res.lrc, res.tlrc), meta };
  }
  return { lines: [], meta };
}

/** 当前曲目歌词：换曲或收到当前曲目 lyrics.changed 广播时重新拉取；桌面播放栏与移动播放条共用。 */
export function useLyrics(trackRef: string | undefined): UseLyricsState {
  const [lines, setLines] = useState<LyricLine[] | null>(null);
  const [meta, setMeta] = useState<LyricsMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchToken, setFetchToken] = useState(0);
  const prevTrackRef = useRef<string | undefined>(undefined);
  const requestSeqRef = useRef(0);

  const matchingRevision = useSyncExternalStore(
    (cb) => roomStore.subscribe(cb),
    () => {
      if (!trackRef) return null;
      const rev = roomStore.getState().lyricsRevision;
      return rev && rev.trackRef === trackRef ? rev : null;
    },
  );

  const refresh = useCallback(() => {
    setFetchToken((n) => n + 1);
  }, []);

  const applyResult = useCallback((res: LyricsResult | null) => {
    requestSeqRef.current += 1;
    const next = extractLyricsState(res);
    setLines(next.lines);
    setMeta(next.meta);
    setLoading(false);
  }, []);

  useEffect(() => {
    const trackChanged = prevTrackRef.current !== trackRef;
    prevTrackRef.current = trackRef;
    const seq = ++requestSeqRef.current;

    if (trackChanged) {
      setLines(null);
      setMeta(null);
    }
    if (!trackRef) {
      setLoading(false);
      return;
    }

    let dead = false;
    setLoading(true);
    api
      .lyrics(trackRef)
      .then((res) => {
        if (dead || seq !== requestSeqRef.current) return;
        const next = extractLyricsState(res);
        setLines(next.lines);
        setMeta(next.meta);
      })
      .catch(() => {
        if (dead || seq !== requestSeqRef.current) return;
        setLines([]);
        setMeta(null);
      })
      .finally(() => {
        if (dead || seq !== requestSeqRef.current) return;
        setLoading(false);
      });
    return () => {
      dead = true;
    };
  }, [trackRef, matchingRevision, fetchToken]);

  return { lines, meta, loading, refresh, applyResult };
}
