import { sendMessage, storage, storageChanged } from '../compat/browser.ts';
import { markedCount, seenPost } from '../shared/messages.ts';
import { isBucketKey, readSeen, seenPrefix, windowKeys } from '../shared/seen-store.ts';
import { DEBUG_KEY, enabledKey, excludeKey, excludeMatcher, isEnabled } from '../shared/settings.ts';
import { findPosts, type SiteName } from './sites.ts';
import { createDwellTracker } from './visibility.ts';

const MARK = 'purefeed-seen';
const DEBUG = 'purefeed-debug';
const SCAN_DELAY_MS = 200;

export async function start(site: SiteName): Promise<void> {
  const local = storage();
  const now = Date.now();
  const items = await local.get([...windowKeys(site, now), DEBUG_KEY, enabledKey(site), excludeKey(site)]);
  const previous = new Set(readSeen(items, site, now).keys());
  let buckets: Record<string, unknown> = items;

  const setDebug = (on: unknown): void => {
    document.documentElement.classList.toggle(DEBUG, on === true);
  };
  setDebug(items[DEBUG_KEY]);

  const ownSeen = seenPrefix(site);
  let isOn = isEnabled(items[enabledKey(site)]);
  let isExcluded = excludeMatcher(items[excludeKey(site)]);
  const isActive = (): boolean => isOn && !isExcluded(location.pathname + location.search);
  let reported: number | null = null;
  const recorded = new Set(previous);
  const marked = new Set<string>();
  const observed = new WeakSet<Element>();
  const ids = new WeakMap<Element, string>();

  const tracker = createDwellTracker((el) => {
    const id = ids.get(el);
    if (!id || !isActive() || recorded.has(id)) return;
    recorded.add(id);
    void sendMessage(seenPost(site, id, Date.now())).catch(() => undefined);
  });

  const scan = (): void => {
    const active = isActive();
    if (!active) marked.clear();
    findPosts(site, document).forEach(({ id, el }) => {
      const isMarked = active && previous.has(id);
      ids.set(el, id);
      el.classList.toggle(MARK, isMarked);
      if (isMarked) marked.add(id);
      if (observed.has(el)) return;
      observed.add(el);
      tracker.observe(el);
    });
    if (marked.size === reported) return;
    reported = marked.size;
    void sendMessage(markedCount(reported)).catch(() => undefined);
  };

  storageChanged().addListener((changes, area) => {
    if (area !== 'local') return;
    if (DEBUG_KEY in changes) setDebug(changes[DEBUG_KEY].newValue);
    const toggled = changes[enabledKey(site)];
    if (toggled) isOn = isEnabled(toggled.newValue);
    const excludes = changes[excludeKey(site)];
    if (excludes) isExcluded = excludeMatcher(excludes.newValue);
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
    if (toggled || excludes || removed.length) scan();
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
