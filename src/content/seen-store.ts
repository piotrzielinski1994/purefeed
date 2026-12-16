export const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PREFIX = 'seen:';

export const seenKey = (site: string, id: string): string => `${PREFIX}${site}:${id}`;

export function splitSeen(items: Record<string, unknown>, now: number): { seen: Set<string>; expired: string[] } {
  const seen = new Set<string>();
  const expired: string[] = [];
  for (const [key, at] of Object.entries(items)) {
    if (!key.startsWith(PREFIX)) continue;
    if (typeof at === 'number' && now - at < RETENTION_MS) seen.add(key);
    else expired.push(key);
  }
  return { seen, expired };
}
