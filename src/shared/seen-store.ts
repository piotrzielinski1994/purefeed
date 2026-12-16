import type { SiteName } from './hosts.ts';

export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PREFIX = 'seen:';

export const isSeenKey = (key: string): boolean => key.startsWith(PREFIX);

export const seenPrefix = (site: SiteName): string => `${PREFIX}${site}:`;

export const seenKey = (site: SiteName, id: string): string => `${seenPrefix(site)}${id}`;

export function splitSeen(items: Record<string, unknown>, now: number): { seen: Set<string>; expired: string[] } {
  const seen = new Set<string>();
  const expired: string[] = [];
  for (const [key, at] of Object.entries(items)) {
    if (!isSeenKey(key)) continue;
    if (typeof at === 'number' && now - at < RETENTION_MS) seen.add(key);
    else expired.push(key);
  }
  return { seen, expired };
}
