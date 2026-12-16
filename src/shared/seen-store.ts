import { PLATFORMS, type SiteName } from './hosts.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;
export const RETENTION_MS = RETENTION_DAYS * DAY_MS;
const PREFIX = 'seen:';
const SITES = PLATFORMS.join('|');
const BUCKET = new RegExp(`^${PREFIX}(${SITES}):\\d{4}-\\d{2}-\\d{2}$`);
const LEGACY = new RegExp(`^${PREFIX}(${SITES}):(.+)$`);

export type Bucket = Record<string, unknown>;

export const isBucket = (value: unknown): value is Bucket => typeof value === 'object' && value !== null && !Array.isArray(value);

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export const isSeenKey = (key: string): boolean => key.startsWith(PREFIX);

export const seenPrefix = (site: SiteName): string => `${PREFIX}${site}:`;

export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

export const bucketKey = (site: SiteName, day: string): string => `${seenPrefix(site)}${day}`;

export const isBucketKey = (key: string): boolean => BUCKET.test(key);

export const windowKeys = (site: SiteName, now: number): string[] =>
  Array.from({ length: RETENTION_DAYS + 1 }, (_, i) => bucketKey(site, dayOf(now - (RETENTION_DAYS - i) * DAY_MS)));

export const readSeen = (items: Record<string, unknown>, site: SiteName, now: number): Map<string, number> =>
  new Map(
    Object.entries(items)
      .filter(([key]) => key.startsWith(seenPrefix(site)) && isBucketKey(key))
      .flatMap(([, value]) => (isBucket(value) ? Object.entries(value) : []))
      .filter((entry): entry is [string, number] => isTime(entry[1]) && now - entry[1] < RETENTION_MS)
      .sort(([, a], [, b]) => a - b),
  );

export function planSweep(items: Record<string, unknown>, now: number): { set: Record<string, Bucket>; remove: string[] } {
  const oldest = dayOf(now - RETENTION_MS);
  const keys = Object.keys(items).filter(isSeenKey);
  const legacy = keys.filter((key) => !isBucketKey(key));
  const expired = keys.filter((key) => isBucketKey(key) && key.slice(-oldest.length) < oldest);
  const fresh = legacy.flatMap((key) => {
    const [, site, id] = LEGACY.exec(key) ?? [];
    const at = items[key];
    if (!site || !id || !isTime(at) || now - at >= RETENTION_MS) return [];
    return [{ target: `${PREFIX}${site}:${dayOf(at)}`, id, at }];
  });
  const set = Object.fromEntries(
    [...new Set(fresh.map(({ target }) => target))].flatMap((target) => {
      const stored = items[target];
      const bucket = isBucket(stored) ? stored : {};
      const added = fresh.filter((r) => r.target === target && !(isTime(bucket[r.id]) && Number(bucket[r.id]) >= r.at));
      if (!added.length) return [];
      return [[target, { ...bucket, ...Object.fromEntries(added.map(({ id, at }) => [id, at])) }]];
    }),
  );
  return { set, remove: [...expired, ...legacy] };
}
