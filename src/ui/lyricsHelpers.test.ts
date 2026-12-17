import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import {
  classifyDurationDiff,
  formatLyricsOffset,
  formatLyricsSourceBadge,
  hasValidLrcTimestamp,
  parseOffsetSecondsToMs,
  translateProviderName,
} from './lyricsHelpers';

const mockT = ((key: string, params?: Record<string, unknown>) => {
  const dict: Record<string, string> = {
    'lyrics.providers.ncm': '网易云音乐',
    'lyrics.providers.qq': 'QQ 音乐',
    'lyrics.providers.bili': '哔哩哔哩',
    'lyrics.providers.local': '本地媒体',
    'lyrics.sourceAuto': '自动匹配',
    'lyrics.sourceManual': '手动匹配',
    'lyrics.sourceCustom': '自定义歌词',
    'lyrics.sourceNone': '无歌词',
    'lyrics.sourceUnmatched': '未匹配',
    'lyrics.matchedFromShort': '{{provider}} · {{title}}',
  };
  let text = dict[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(`{{${k}}}`, String(v));
    }
  }
  return text;
}) as unknown as TFunction;

describe('lyricsHelpers', () => {
  it('validates LRC timestamps', () => {
    expect(hasValidLrcTimestamp('[00:12.34]Hello')).toBe(true);
    expect(hasValidLrcTimestamp('[1:02:345]NCM format')).toBe(true);
    expect(hasValidLrcTimestamp('[120:00]Long track')).toBe(true);
    expect(hasValidLrcTimestamp('plain text without timestamps')).toBe(false);
    expect(hasValidLrcTimestamp('[ar:Artist]\n[ti:Title]')).toBe(false);
  });

  it('parses offset seconds input to ms', () => {
    expect(parseOffsetSecondsToMs('')).toBe(0);
    expect(parseOffsetSecondsToMs('  ')).toBe(0);
    expect(parseOffsetSecondsToMs('1.5')).toBe(1500);
    expect(parseOffsetSecondsToMs('-0.5')).toBe(-500);
    expect(parseOffsetSecondsToMs('0')).toBe(0);
    expect(parseOffsetSecondsToMs('abc')).toBeNull();
  });

  it('formats lyrics offsets cleanly', () => {
    expect(formatLyricsOffset(0)).toBe('0.0s');
    expect(formatLyricsOffset(-0)).toBe('0.0s');
    expect(formatLyricsOffset(500)).toBe('+0.5s');
    expect(formatLyricsOffset(-500)).toBe('-0.5s');
    expect(formatLyricsOffset(1000)).toBe('+1.0s');
    expect(formatLyricsOffset(1500)).toBe('+1.5s');
    expect(formatLyricsOffset(-150)).toBe('-0.15s');
    expect(formatLyricsOffset(Number.NaN)).toBe('0.0s');
  });

  it('classifies duration differences and tones', () => {
    expect(classifyDurationDiff(0, 200_000)).toBeNull();
    expect(classifyDurationDiff(200_000, 0)).toBeNull();
    expect(classifyDurationDiff(200_300, 200_000)).toEqual({
      kind: 'same',
      diffMs: 0,
      tone: 'match',
    });
    expect(classifyDurationDiff(202_000, 200_000)).toEqual({
      kind: 'ahead',
      diffMs: 2000,
      tone: 'match',
    });
    expect(classifyDurationDiff(188_000, 200_000)).toEqual({
      kind: 'behind',
      diffMs: 12_000,
      tone: 'normal',
    });
    expect(classifyDurationDiff(240_000, 200_000)).toEqual({
      kind: 'ahead',
      diffMs: 40_000,
      tone: 'far',
    });
  });

  it('translates provider names and formats source badges', () => {
    expect(translateProviderName('ncm', mockT)).toBe('网易云音乐');
    expect(translateProviderName('qq', mockT)).toBe('QQ 音乐');
    expect(translateProviderName('custom_src', mockT)).toBe('custom_src');

    expect(
      formatLyricsSourceBadge(
        {
          source: 'auto',
          editable: true,
          offset_ms: 0,
          matched_provider: 'ncm',
          matched_title: '晴天',
        },
        mockT,
        'full',
      ),
    ).toBe('自动匹配 · 网易云音乐 · 晴天');

    expect(
      formatLyricsSourceBadge(
        {
          source: 'manual',
          editable: true,
          offset_ms: 0,
          matched_provider: 'qq',
          matched_title: '晴天',
        },
        mockT,
        'compact',
      ),
    ).toBe('手动匹配 · 晴天');

    expect(
      formatLyricsSourceBadge({ source: 'custom', editable: true, offset_ms: 0 }, mockT),
    ).toBe('自定义歌词');
    expect(
      formatLyricsSourceBadge({ source: 'none', editable: true, offset_ms: 0 }, mockT),
    ).toBe('无歌词');
    expect(formatLyricsSourceBadge(null, mockT)).toBe('未匹配');
  });
});
