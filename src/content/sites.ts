import { PLATFORM_HOSTS, type SiteName } from '../shared/hosts.ts';
import { DEFAULT_SELECTORS } from '../shared/settings.ts';

export type { SiteName };
export type Post = { id: string; el: HTMLElement };

type Site = { idOf(el: HTMLElement): string | null; target(el: HTMLElement): HTMLElement };

const firstMatch = (el: HTMLElement, selector: string, pattern: RegExp): string | null => {
  for (const a of el.querySelectorAll<HTMLAnchorElement>(selector)) {
    const m = pattern.exec(a.getAttribute('href') ?? '');
    if (m) return m[1];
  }
  return null;
};

const X_STATUS = /^(?:https:\/\/x\.com)?\/[^/]+\/status\/(\d+)(?:[/?#]|$)/;
const WYKOP_ENTRY = /^(?:https:\/\/wykop\.pl)?\/wpis\/(\d+)(?:[/?#]|$)/;

const SITES: Record<SiteName, Site> = {
  reddit: {
    idOf: (el) => (el.id.startsWith('t3_') ? el.id : (el.querySelector('[id^="t3_"]')?.id ?? null)),
    target: (el) => el.closest<HTMLElement>('article') ?? el,
  },
  wykop: {
    idOf: (el) => {
      const link = el.id.startsWith('link-') ? el.id : el.querySelector('[id^="link-"]')?.id;
      if (link) return link;
      const entry = firstMatch(el, 'a[href*="/wpis/"]', WYKOP_ENTRY);
      return entry ? `entry-${entry}` : null;
    },
    target: (el) => el,
  },
  x: {
    idOf: (el) =>
      firstMatch(el, 'a[id$="-time"]', X_STATUS) ??
      firstMatch(el, 'a[href*="/status/"]:has(time)', X_STATUS) ??
      firstMatch(el, 'a[href*="/status/"]', X_STATUS),
    target: (el) => el,
  },
};

export const siteFor = (hostname: string): SiteName | null =>
  Object.hasOwn(PLATFORM_HOSTS, hostname) ? PLATFORM_HOSTS[hostname as keyof typeof PLATFORM_HOSTS] : null;

export function findPosts(site: SiteName, root: ParentNode, selector = DEFAULT_SELECTORS[site]): Post[] {
  const { idOf, target } = SITES[site];
  return [...root.querySelectorAll<HTMLElement>(selector)]
    .filter((el) => !el.parentElement?.closest(selector))
    .flatMap((el) => {
      const id = idOf(el);
      return id ? [{ id, el: target(el) }] : [];
    });
}
