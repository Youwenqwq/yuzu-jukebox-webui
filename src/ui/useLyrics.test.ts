import { describe, expect, it, vi } from 'vitest';

vi.mock('../app/session', () => ({
  api: {},
  roomStore: {},
}));

import type { LyricsMeta } from '../api/types';
import { extractLyricsState } from './useLyrics';

describe('extractLyricsState', () => {
  it('returns empty lines and null meta for null responses (legacy 501)', () => {
    expect(extractLyricsState(null)).toEqual({ lines: [], meta: null });
  });

  it('parses LRC with translation and preserves meta', () => {
    const meta: LyricsMeta = {
      source: 'manual',
      editable: true,
      offset_ms: -150,
      matched_track_ref: 'ncm:1001',
      matched_provider: 'ncm',
      matched_title: 'Song',
      matched_artist: 'Artist',
      matched_duration_ms: 180_000,
    };
    const result = extractLyricsState({
      type: 'lrc',
      lrc: '[00:01.00]Hello\n[00:05.00]World',
      tlrc: '[00:01.00]你好',
      meta,
    });
    expect(result.meta).toEqual(meta);
    expect(result.lines).toEqual([
      { timeMs: 1000, text: 'Hello', translation: '你好' },
      { timeMs: 5000, text: 'World' },
    ]);
  });

  it('handles legacy LRC responses without meta', () => {
    const result = extractLyricsState({
      type: 'lrc',
      lrc: '[00:02.50]Line',
    });
    expect(result.meta).toBeNull();
    expect(result.lines).toEqual([{ timeMs: 2500, text: 'Line' }]);
  });

  it('preserves meta while returning empty lines for type none (unmatched / marked none)', () => {
    const unmatchedMeta: LyricsMeta = {
      source: 'unmatched',
      editable: true,
      offset_ms: 0,
      suggested_query: 'Song Artist',
    };
    expect(
      extractLyricsState({
        type: 'none',
        lrc: '',
        meta: unmatchedMeta,
      }),
    ).toEqual({
      lines: [],
      meta: unmatchedMeta,
    });

    const noneMeta: LyricsMeta = {
      source: 'none',
      editable: true,
      offset_ms: 0,
    };
    expect(
      extractLyricsState({
        type: 'none',
        lrc: '',
        meta: noneMeta,
      }),
    ).toEqual({
      lines: [],
      meta: noneMeta,
    });
  });
});
