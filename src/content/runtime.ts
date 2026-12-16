import { storage, storageChanged } from '../compat/browser.ts';
import { DEBUG_KEY } from '../shared/settings.ts';
import { seenKey, splitSeen } from './seen-store.ts';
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
  storageChanged().addListener((changes, area) => {
    if (area === 'local' && DEBUG_KEY in changes) setDebug(changes[DEBUG_KEY].newValue);
  });

  const recorded = new Set(previous);
  const observed = new WeakSet<Element>();
  const ids = new WeakMap<Element, string>();

  const tracker = createDwellTracker((el) => {
    const id = ids.get(el);
    if (!id) return;
    const key = seenKey(site, id);
    if (recorded.has(key)) return;
    recorded.add(key);
    void local.set({ [key]: Date.now() });
  });

  const scan = (): void => {
    for (const { id, el } of findPosts(site, document)) {
      ids.set(el, id);
      el.classList.toggle(MARK, previous.has(seenKey(site, id)));
      if (!observed.has(el)) {
        observed.add(el);
        tracker.observe(el);
      }
    }
  };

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
