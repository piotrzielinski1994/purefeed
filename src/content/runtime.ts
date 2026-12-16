import { sendMessage, storage, storageChanged } from '../compat/browser.ts';
import { markedCount, seenPost } from '../shared/messages.ts';
import { isBucketKey, readSeen, seenPrefix, windowKeys } from '../shared/seen-store.ts';
import { allowKey, DEBUG_KEY, enabledKey, isEnabled, pageSelector, postSelector, selectorKey } from '../shared/settings.ts';
import { findPosts, type SiteName } from './sites.ts';
import { createDwellTracker } from './visibility.ts';

const MARK = 'purefeed-seen';
const DEBUG = 'purefeed-debug';
const SCAN_DELAY_MS = 200;

export async function start(site: SiteName): Promise<void> {
  const local = storage();
  const now = Date.now();
  const items = await local.get([...windowKeys(site, now), DEBUG_KEY, enabledKey(site), allowKey(site), selectorKey(site)]);
  const previous = new Set(readSeen(items, site, now).keys());
  let buckets: Record<string, unknown> = items;

  const setDebug = (on: unknown): void => {
    document.documentElement.classList.toggle(DEBUG, on === true);
  };
  setDebug(items[DEBUG_KEY]);

  const ownSeen = seenPrefix(site);
  let isOn = isEnabled(items[enabledKey(site)]);
  let allowed = items[allowKey(site)];
  let selector = items[selectorKey(site)];
  let selectorFor = pageSelector(site, allowed, selector);
  const activeSelector = (): string | null => (isOn ? selectorFor(location.pathname + location.search) : null);
  let reported: number | null = null;
  const recorded = new Set(previous);
  const marked = new Set<string>();
  let markedEls = new Set<HTMLElement>();
  const observed = new WeakSet<Element>();
  const ids = new WeakMap<Element, string>();

  const tracker = createDwellTracker((el) => {
    const id = ids.get(el);
    if (!id || activeSelector() === null || recorded.has(id)) return;
    recorded.add(id);
    void sendMessage(seenPost(site, id, Date.now())).catch(() => undefined);
  });

  const scan = (): void => {
    const active = activeSelector();
    if (active === null) marked.clear();
    const nowMarked = new Set<HTMLElement>();
    findPosts(site, document, active ?? postSelector(site, selector)).forEach(({ id, el }) => {
      ids.set(el, id);
      if (active !== null && previous.has(id)) {
        nowMarked.add(el);
        marked.add(id);
      }
      if (observed.has(el)) return;
      observed.add(el);
      tracker.observe(el);
    });
    markedEls.forEach((el) => {
      if (!nowMarked.has(el)) el.classList.remove(MARK);
    });
    nowMarked.forEach((el) => {
      el.classList.add(MARK);
    });
    markedEls = nowMarked;
    if (marked.size === reported) return;
    reported = marked.size;
    void sendMessage(markedCount(reported)).catch(() => undefined);
  };

  storageChanged().addListener((changes, area) => {
    if (area !== 'local') return;
    if (DEBUG_KEY in changes) setDebug(changes[DEBUG_KEY].newValue);
    const toggled = changes[enabledKey(site)];
    if (toggled) isOn = isEnabled(toggled.newValue);
    const allowChange = changes[allowKey(site)];
    const selectorChange = changes[selectorKey(site)];
    if (allowChange) allowed = allowChange.newValue;
    if (selectorChange) selector = selectorChange.newValue;
    if (allowChange || selectorChange) selectorFor = pageSelector(site, allowed, selector);
    const changed = Object.keys(changes).filter((key) => key.startsWith(ownSeen) && isBucketKey(key));
    const before = readSeen(buckets, site, now);
    buckets = { ...buckets, ...Object.fromEntries(changed.map((key) => [key, changes[key].newValue])) };
    const after = readSeen(buckets, site, now);
    const removed = [...before.keys()].filter((id) => !after.has(id));
    removed.forEach((id) => {
      previous.delete(id);
      recorded.delete(id);
      marked.delete(id);
    });
    if (toggled || allowChange || selectorChange || removed.length) scan();
  });

  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      scan();
    }, SCAN_DELAY_MS);
  }).observe(document.body, { childList: true, subtree: true });
  scan();
}
