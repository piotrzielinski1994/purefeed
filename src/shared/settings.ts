import type { SiteName } from './hosts.ts';

export const DEBUG_KEY = 'setting:debug';

export const enabledKey = (site: SiteName): string => `setting:enabled:${site}`;

export const excludeKey = (site: SiteName): string => `setting:exclude:${site}`;

export const isEnabled = (value: unknown): boolean => value !== false;

export const excludePatterns = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((p): p is string => typeof p === 'string' && p !== '') : [];

export function compilePattern(source: string): RegExp | null {
  try {
    return new RegExp(source);
  } catch {
    return null;
  }
}

export function excludeMatcher(value: unknown): (path: string) => boolean {
  const patterns = excludePatterns(value).flatMap((source) => compilePattern(source) ?? []);
  return (path) => patterns.some((pattern) => pattern.test(path));
}
