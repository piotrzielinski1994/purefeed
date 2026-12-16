import { sendMessage, storage, storageChanged } from '../compat/browser.ts';
import { markedCount } from '../shared/messages.ts';
import { seenKey, seenPrefix, splitSeen } from '../shared/seen-store.ts';
import { DEBUG_KEY, enabledKey, isEnabled } from '../shared/settings.ts';
import { findPosts, type SiteName } from './sites.ts';
import { createDwellTracker } from './visibility.ts';

const MARK = 'purefeed-seen';
const DEBUG = 'purefeed-debug';
const SCAN_DELAY_MS = 200;

export async function start(site: SiteName): Promise<void> {
  const local = storage();
  const items = await local.get(null);
  const { seen: previous, expired } = splitSeen(items, Date.now());
  if (expired.length) await local.remove(expired);

  const setDebug = (on: unknown): void => {
    document.documentElement.classList.toggle(DEBUG, on === true);
  };
  setDebug(items[DEBUG_KEY]);

  const ownSeen = seenPrefix(site);
  let isOn = isEnabled(items[enabledKey(site)]);
  let reported: number | null = null;
  const recorded = new Set(previous);
  const marked = new Set<string>();
  const observed = new WeakSet<Element>();
  const ids = new WeakMap<Element, string>();

  const tracker = createDwellTracker((el) => {
    const id = ids.get(el);
    if (!id || !isOn) return;
    const key = seenKey(site, id);
    if (recorded.has(key)) return;
    recorded.add(key);
    void local.set({ [key]: Date.now() });
  });

  const scan = (): void => {
    findPosts(site, document).forEach(({ id, el }) => {
      const key = seenKey(site, id);
      const isMarked = isOn && previous.has(key);
      ids.set(el, id);
      el.classList.toggle(MARK, isMarked);
      if (isMarked) marked.add(key);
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
    if (toggled) {
      isOn = isEnabled(toggled.newValue);
      if (!isOn) marked.clear();
    }
    const removed = Object.keys(changes).filter((key) => key.startsWith(ownSeen) && changes[key].newValue === undefined);
    removed.forEach((key) => {
      previous.delete(key);
      recorded.delete(key);
      marked.delete(key);
    });
    if (toggled || removed.length) scan();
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
