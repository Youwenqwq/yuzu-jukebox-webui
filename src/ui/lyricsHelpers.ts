import type { TFunction } from 'i18next';
import type { LyricsMeta } from '../api/types';

export const LRC_TIMESTAMP_RE = /\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/;

/** 校验 LRC 文本至少包含一个有效的时间戳标签（[mm:ss]、[mm:ss.xx] 或 [mm:ss:xx]）。 */
export function hasValidLrcTimestamp(lrc: string): boolean {
  return LRC_TIMESTAMP_RE.test(lrc);
}

/** 将秒数输入字符串解析为毫秒整数；空串返回 0，非法数字返回 null。 */
export function parseOffsetSecondsToMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const seconds = Number(trimmed);
  if (!Number.isFinite(seconds)) return null;
  return Math.round(seconds * 1000);
}

/** 毫秒偏移 → 带符号秒数文本（0.0s / +0.5s / -1.0s / -0.15s）。 */
export function formatLyricsOffset(offsetMs: number): string {
  if (!Number.isFinite(offsetMs)) return '0.0s';
  const roundedMs = Math.round(offsetMs / 10) * 10;
  if (roundedMs === 0) return '0.0s';
  const sign = roundedMs > 0 ? '+' : '-';
  const absMs = Math.abs(roundedMs);
  const secs = absMs / 1000;
  const text = absMs % 100 === 0 ? secs.toFixed(1) : secs.toFixed(2);
  return `${sign}${text}s`;
}

export interface DurationDiffInfo {
  kind: 'same' | 'ahead' | 'behind';
  diffMs: number;
  tone: 'match' | 'normal' | 'far';
}

/**
 * 对比候选曲目与当前曲目的时长差：
 * - ≤3s 标为正向匹配（match）
 * - >30s 标为弱化提示（far）
 */
export function classifyDurationDiff(
  candidateMs: number,
  trackMs: number,
): DurationDiffInfo | null {
  if (candidateMs <= 0 || trackMs <= 0) return null;
  const diffMs = candidateMs - trackMs;
  const absMs = Math.abs(diffMs);
  const absSec = Math.round(absMs / 1000);
  const tone: DurationDiffInfo['tone'] = absSec <= 3 ? 'match' : absSec > 30 ? 'far' : 'normal';
  if (absSec === 0) {
    return { kind: 'same', diffMs: 0, tone: 'match' };
  }
  return {
    kind: diffMs > 0 ? 'ahead' : 'behind',
    diffMs: absMs,
    tone,
  };
}

const PROVIDER_KEYS: Record<string, 'ncm' | 'qq' | 'bili' | 'local'> = {
  ncm: 'ncm',
  qq: 'qq',
  bili: 'bili',
  bill: 'bili',
  bilibili: 'bili',
  local: 'local',
};

/** 复用 lyrics.providers.* 翻译平台展示名。 */
export function translateProviderName(provider: string | undefined, t: TFunction): string {
  if (!provider) return '';
  const key = PROVIDER_KEYS[provider];
  return key ? t(`lyrics.providers.${key}`) : provider;
}

/** 生成歌词来源徽标文案（full 含来源平台名，compact 适合窄侧栏）。 */
export function formatLyricsSourceBadge(
  meta: LyricsMeta | null,
  t: TFunction,
  mode: 'full' | 'compact' = 'full',
): string {
  if (!meta) return t('lyrics.sourceUnmatched');
  switch (meta.source) {
    case 'auto':
    case 'manual': {
      const sourceLabel = meta.source === 'auto' ? t('lyrics.sourceAuto') : t('lyrics.sourceManual');
      if (mode === 'full' && meta.matched_provider && meta.matched_title) {
        const provider = translateProviderName(meta.matched_provider, t);
        return `${sourceLabel} · ${t('lyrics.matchedFromShort', { provider, title: meta.matched_title })}`;
      }
      if (meta.matched_title) {
        return `${sourceLabel} · ${meta.matched_title}`;
      }
      return sourceLabel;
    }
    case 'custom':
      return t('lyrics.sourceCustom');
    case 'none':
      return t('lyrics.sourceNone');
    case 'unmatched':
      return t('lyrics.sourceUnmatched');
    case 'native':
    default:
      return '';
  }
}
