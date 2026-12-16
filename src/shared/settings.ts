import type { SiteName } from './hosts.ts';

export const DEBUG_KEY = 'setting:debug';

export const enabledKey = (site: SiteName): string => `setting:enabled:${site}`;

export const allowKey = (site: SiteName): string => `setting:allow:${site}`;

export const selectorKey = (site: SiteName): string => `setting:selector:${site}`;

export const isEnabled = (value: unknown): boolean => value !== false;

export const DEFAULT_ALLOWED: Record<SiteName, readonly string[]> = {
  reddit: ['^/(best/|hot/|new/|top/|rising/)?(\\?|$)', '^/r/(popular|all)/'],
  wykop: ['^/(strona/\\d+/?)?(\\?|$)', '^/wykopalisko', '^/hity', '^/mikroblog'],
  x: ['^/home(\\?|$)'],
};

export const DEFAULT_SELECTORS: Record<SiteName, string> = {
  reddit: 'shreddit-post[id^="t3_"]',
  wykop: 'section.link-block[id^="link-"], section.entry[id], section.thread[id]',
  x: 'article',
};

export type AllowedPath = { path: string; selector: string };

const toAllowedPath = (value: unknown): AllowedPath[] => {
  if (typeof value === 'string') return value === '' ? [] : [{ path: value, selector: '' }];
  const { path, selector } = (value ?? {}) as Partial<Record<keyof AllowedPath, unknown>>;
  return typeof path === 'string' && path !== '' ? [{ path, selector: typeof selector === 'string' ? selector : '' }] : [];
};

export const allowedPaths = (site: SiteName, value: unknown): AllowedPath[] =>
  Array.isArray(value) ? value.flatMap(toAllowedPath) : DEFAULT_ALLOWED[site].map((path) => ({ path, selector: '' }));

export const storedPaths = (paths: readonly AllowedPath[]): Array<string | AllowedPath> =>
  paths.filter(({ path }) => path !== '').map(({ path, selector }) => (selector === '' ? path : { path, selector }));

export function compilePattern(source: string): RegExp | null {
  try {
    return new RegExp(source);
  } catch {
    return null;
  }
}

export function isValidSelector(selector: string): boolean {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

const usable = (selector: unknown): selector is string => typeof selector === 'string' && selector.trim() !== '' && isValidSelector(selector);

export const postSelector = (site: SiteName, value: unknown): string => (usable(value) ? value : DEFAULT_SELECTORS[site]);

export function pageSelector(site: SiteName, allowed: unknown, selector: unknown): (path: string) => string | null {
  const main = postSelector(site, selector);
  const rules = allowedPaths(site, allowed).flatMap(({ path, selector }) => {
    const pattern = compilePattern(path);
    return pattern ? [{ pattern, selector: usable(selector) ? selector : main }] : [];
  });
  return (path) => (rules.length === 0 ? main : (rules.find(({ pattern }) => pattern.test(path))?.selector ?? null));
}
