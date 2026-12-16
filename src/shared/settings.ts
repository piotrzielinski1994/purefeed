import type { SiteName } from './hosts.ts';

export const DEBUG_KEY = 'setting:debug';

export const enabledKey = (site: SiteName): string => `setting:enabled:${site}`;

export const allowKey = (site: SiteName): string => `setting:allow:${site}`;

export const isEnabled = (value: unknown): boolean => value !== false;

export const DEFAULT_ALLOWED: Record<SiteName, readonly string[]> = {
  reddit: ['^/(best/|hot/|new/|top/|rising/)?(\\?|$)', '^/r/(popular|all)/'],
  wykop: ['^/(strona/\\d+/?)?(\\?|$)', '^/wykopalisko', '^/hity', '^/mikroblog'],
  x: ['^/home(\\?|$)'],
};

export const allowedPatterns = (site: SiteName, value: unknown): string[] =>
  Array.isArray(value) ? value.filter((p): p is string => typeof p === 'string' && p !== '') : [...DEFAULT_ALLOWED[site]];

export function compilePattern(source: string): RegExp | null {
  try {
    return new RegExp(source);
  } catch {
    return null;
  }
}

export function allowMatcher(site: SiteName, value: unknown): (path: string) => boolean {
  const patterns = allowedPatterns(site, value).flatMap((source) => compilePattern(source) ?? []);
  return (path) => patterns.length === 0 || patterns.some((pattern) => pattern.test(path));
}
