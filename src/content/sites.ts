export type SiteName = 'reddit' | 'wykop' | 'x';
export type Post = { id: string; el: HTMLElement };

type Site = { selector: string; idOf(el: HTMLElement): string | null; target(el: HTMLElement): HTMLElement };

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
    selector: 'shreddit-post[id^="t3_"]',
    idOf: (el) => el.id,
    target: (el) => el.closest<HTMLElement>('article') ?? el,
  },
  wykop: {
    selector: 'section.link-block[id^="link-"], section.entry[id], section.thread[id]',
    idOf: (el) => {
      if (el.matches('section.link-block')) return `link-${el.id.slice('link-'.length)}`;
      const entry = firstMatch(el, 'a[href*="/wpis/"]', WYKOP_ENTRY);
      return entry ? `entry-${entry}` : null;
    },
    target: (el) => el,
  },
  x: {
    selector: 'article',
    idOf: (el) => firstMatch(el, 'a[href*="/status/"]:has(time)', X_STATUS) ?? firstMatch(el, 'a[href*="/status/"]', X_STATUS),
    target: (el) => el,
  },
};

const HOSTS: Record<string, SiteName> = { 'www.reddit.com': 'reddit', 'wykop.pl': 'wykop', 'x.com': 'x' };

export const siteFor = (hostname: string): SiteName | null => HOSTS[hostname] ?? null;

export function findPosts(site: SiteName, root: ParentNode): Post[] {
  const { selector, idOf, target } = SITES[site];
  return [...root.querySelectorAll<HTMLElement>(selector)]
    .filter((el) => !el.parentElement?.closest(selector))
    .flatMap((el) => {
      const id = idOf(el);
      return id ? [{ id, el: target(el) }] : [];
    });
}
