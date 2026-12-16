import { PLATFORMS, type SiteName } from './hosts.ts';

const TYPE = 'purefeed:marked-count';
const SEEN = 'purefeed:seen';
const CLEAR = 'purefeed:clear-history';

export type MarkedCount = { type: typeof TYPE; count: number };

export const markedCount = (count: number): MarkedCount => ({ type: TYPE, count });

export function isMarkedCount(value: unknown): value is MarkedCount {
  const message = value as Partial<Record<keyof MarkedCount, unknown>> | null;
  return (
    typeof message === 'object' && message !== null && message.type === TYPE && Number.isInteger(message.count) && Number(message.count) >= 0
  );
}

export type SeenPost = { type: typeof SEEN; site: SiteName; id: string; at: number };

export const seenPost = (site: SiteName, id: string, at: number): SeenPost => ({ type: SEEN, site, id, at });

export function isSeenPost(value: unknown): value is SeenPost {
  const message = value as Partial<Record<keyof SeenPost, unknown>> | null;
  return (
    typeof message === 'object' &&
    message !== null &&
    message.type === SEEN &&
    PLATFORMS.some((site) => site === message.site) &&
    typeof message.id === 'string' &&
    message.id !== '' &&
    Number.isFinite(message.at)
  );
}

export type ClearHistory = { type: typeof CLEAR };

export const clearHistory = (): ClearHistory => ({ type: CLEAR });

export const isClearHistory = (value: unknown): value is ClearHistory =>
  typeof value === 'object' && value !== null && (value as Partial<ClearHistory>).type === CLEAR;

export const isCleared = (response: unknown): boolean =>
  typeof response === 'object' && response !== null && (response as { ok?: unknown }).ok === true;
