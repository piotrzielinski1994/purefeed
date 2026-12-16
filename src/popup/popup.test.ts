import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, type Mock, vi } from 'vitest';

const DAY = 24 * 60 * 60 * 1000;
const BODY = (
  readFileSync(fileURLToPath(import.meta.url).replace(/popup\.test\.ts$/, 'popup.html'), 'utf8').match(/<body>([\s\S]*)<\/body>/)?.[1] ?? ''
).replace(/<script[\s\S]*?<\/script>/g, '');
const COUNT = /^(-|\d{1,3}(,\d{3})*)$/;

type Keys = null | undefined | string | string[] | Record<string, unknown>;

let store: Record<string, unknown>;
let local: {
  get: Mock<(keys?: Keys) => Promise<Record<string, unknown>>>;
  set: Mock<(items: Record<string, unknown>) => Promise<void>>;
  remove: Mock<(keys: string | string[]) => Promise<void>>;
};

const pick = (keys: Keys): Record<string, unknown> => {
  if (keys === null || keys === undefined) return { ...store };
  if (typeof keys === 'string' || Array.isArray(keys))
    return Object.fromEntries(
      [keys]
        .flat()
        .filter((k) => k in store)
        .map((k) => [k, store[k]]),
    );
  return { ...keys, ...pick(Object.keys(keys)) };
};
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const nameOf = (el: Element): string => {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  const by = el.getAttribute('aria-labelledby');
  if (by)
    return by
      .split(/\s+/)
      .map((id) => text(document.getElementById(id)))
      .join(' ');
  const forLabel = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
  return text(forLabel ?? el.closest('label') ?? el);
};
const patterns = (label: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')].filter((input) => nameOf(input) === `Allowed path on ${label}`);
const type = (input: HTMLInputElement | undefined, value: string) => {
  if (!input) throw new Error('no input');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const field = (name: string) =>
  [...document.querySelectorAll<HTMLInputElement>('input[type="text"]')].filter((input) => nameOf(input) === name);
const shown = (el: Element) => !el.closest('[hidden]');
const checkboxes = () => [...document.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
const on = (el: Element | undefined) => (el ? el.getAttribute('aria-checked') === 'true' : undefined);
const platformBoxes = () => checkboxes().filter((b) => nameOf(b).startsWith('Hide seen posts on '));
const toggle = (label: string) => checkboxes().find((b) => nameOf(b) === `Hide seen posts on ${label}`);
const debugBox = () => checkboxes().find((b) => nameOf(b).startsWith('Debug mode'));
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => shown(b) && nameOf(b) === name);
const click = async (name: string) => {
  await vi.waitFor(() => expect(button(name)?.disabled).toBe(false));
  button(name)?.click();
};
const count = (label: string): string | undefined => {
  for (let el = toggle(label)?.parentElement; el && el !== document.body; el = el.parentElement) {
    if (platformBoxes().filter((b) => el.contains(b)).length > 1) return undefined;
    const cell = [...el.querySelectorAll('*')].find((c) => c.children.length === 0 && COUNT.test(text(c)));
    if (cell) return text(cell);
  }
  return undefined;
};
const counts = () => ['Reddit', 'Wykop', 'X'].map(count);
const shownText = () => {
  const copy = document.body.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll('[hidden], script, style')) el.remove();
  return text(copy);
};
const controls = () => [...platformBoxes(), debugBox(), button('Clear history')];
const open = async () => {
  document.body.innerHTML = BODY;
  vi.resetModules();
  background = [];
  installed = [];
  await import('../background/main.ts');
  await import('./popup.tsx');
};
const loaded = () => vi.waitFor(() => expect(count('Reddit') ?? '').toMatch(/^\d/));
const seen = (site: string) =>
  Object.entries(store)
    .filter(([k]) => k.startsWith(`seen:${site}:`))
    .reduce((n, [, bucket]) => n + Object.keys(bucket as object).length, 0);
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
const buckets = (site: string, entries: Record<string, number>) => {
  const out: Record<string, Record<string, number>> = {};
  for (const [id, at] of Object.entries(entries)) {
    out[`seen:${site}:${dayOf(at)}`] ??= {};
    out[`seen:${site}:${dayOf(at)}`][id] = at;
  }
  return out;
};
const isLegacy = (key: string) => /^seen:[^:]+:/.test(key) && !/^seen:[^:]+:\d{4}-\d{2}-\d{2}$/.test(key);

type Listener = (message: unknown, sender: object, sendResponse: (response?: unknown) => void) => unknown;

let background: Listener[];
let installed: Array<(details: unknown) => void>;
let send: Mock<(message: unknown) => Promise<unknown>>;

const deliver = (message: unknown) =>
  new Promise<unknown>((resolve, reject) => {
    let waits = false;
    for (const listener of background) {
      const result = listener(message, {}, resolve);
      if (result === true) waits = true;
      else if (result instanceof Promise) {
        waits = true;
        result.then(resolve, reject);
      }
    }
    if (!waits) resolve(undefined);
  });
const runtime = () => ({
  sendMessage: send,
  onMessage: {
    addListener: (cb: Listener) => {
      background.push(cb);
    },
  },
  onInstalled: {
    addListener: (cb: (details: unknown) => void) => {
      installed.push(cb);
    },
  },
  onStartup: { addListener: () => undefined },
});
const sweepInBackground = async () => {
  vi.resetModules();
  background = [];
  installed = [];
  await import('../background/main.ts');
  for (const cb of installed) cb({ reason: 'update' });
  await vi.waitFor(() => expect(Object.keys(store).filter(isLegacy)).toEqual([]));
};

beforeEach(() => {
  store = {};
  background = [];
  installed = [];
  send = vi.fn(deliver);
  local = {
    get: vi.fn(async (keys?: Keys) => pick(keys)),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const k of [keys].flat()) delete store[k];
    }),
  };
  vi.stubGlobal('chrome', { runtime: runtime(), storage: { local, onChanged: { addListener: () => undefined } } });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

it('shows the stored debug setting and saves the checkbox state', async () => {
  store = { 'setting:debug': true };
  await open();
  await vi.waitFor(() => expect(on(debugBox())).toBe(true));

  debugBox()?.click();
  await vi.waitFor(() => expect(store['setting:debug']).toBe(false));
});

it('shows a checked platform checkbox for Reddit, Wykop and X in that order if storage is empty', async () => {
  await open();
  await loaded();

  expect(platformBoxes().map(nameOf)).toEqual(['Hide seen posts on Reddit', 'Hide seen posts on Wykop', 'Hide seen posts on X']);
  expect(platformBoxes().map(on)).toEqual([true, true, true]);
});

it('shows a platform unchecked if its setting is stored as false', async () => {
  store = { 'setting:enabled:x': false };
  await open();
  await loaded();

  expect([on(toggle('Reddit')), on(toggle('Wykop')), on(toggle('X'))]).toEqual([true, true, false]);
});

it('saves only the changed platform setting at once if a platform checkbox changes', async () => {
  store = { 'setting:debug': true };
  await open();
  await loaded();

  toggle('Wykop')?.click();
  await vi.waitFor(() => expect(store).toEqual({ 'setting:debug': true, 'setting:enabled:wykop': false }));
  toggle('Wykop')?.click();
  await vi.waitFor(() => expect(store).toEqual({ 'setting:debug': true, 'setting:enabled:wykop': true }));
});

it('shows the number of unexpired seen records per platform', async () => {
  const now = Date.now();
  store = {
    ...buckets('reddit', { t3_a: now - DAY, t3_b: now - DAY, t3_old: now - 30 * DAY }),
    ...buckets('wykop', { 'link-1': now - DAY }),
    'setting:debug': false,
  };
  await open();
  await loaded();

  expect(counts()).toEqual(['2', '1', '0']);
});

it('shows the seen count in en-US grouping also if the platform is turned off', async () => {
  const now = Date.now();
  store = { [`seen:reddit:${dayOf(now - DAY)}`]: Object.fromEntries(Array.from({ length: 1284 }, (_, i) => [`t3_${i}`, now - DAY])) };
  store['setting:enabled:reddit'] = false;
  await open();
  await loaded();

  expect(count('Reddit')).toBe('1,284');
  expect(on(toggle('Reddit'))).toBe(false);
});

it('shows dashes and disabled controls until the storage read resolves', async () => {
  const pending: Array<() => void> = [];
  local.get.mockImplementation((keys?: Keys) => new Promise((resolve) => pending.push(() => resolve(pick(keys)))));
  store = buckets('reddit', { t3_a: Date.now() - DAY });
  await open();

  await vi.waitFor(() => expect(counts()).toEqual(['-', '-', '-']));
  expect(controls()).toHaveLength(5);
  expect(controls().map((c) => c?.disabled)).toEqual([true, true, true, true, true]);

  for (const release of pending) release();
  await vi.waitFor(() => expect(controls().map((c) => c?.disabled)).toEqual([false, false, false, false, false]));
});

it('shows dashes, disabled controls and an error if the storage read fails', async () => {
  local.get.mockRejectedValue(new Error('read failed'));
  await open();

  await vi.waitFor(() => expect(shownText()).toContain('Could not read history.'));
  expect(counts()).toEqual(['-', '-', '-']);
  expect(controls()).toHaveLength(5);
  expect(controls().map((c) => c?.disabled)).toEqual([true, true, true, true, true]);
});

it('disables Clear history and shows the empty text if no seen record is stored', async () => {
  store = { 'setting:debug': true, 'setting:enabled:x': false };
  await open();
  await loaded();

  expect(counts()).toEqual(['0', '0', '0']);
  expect(button('Clear history')?.disabled).toBe(true);
  expect(shownText()).toContain('No seen posts yet.');
});

it('asks in the popup to delete N seen posts and deletes nothing if Clear history is clicked', async () => {
  const confirm = vi.fn(() => true);
  vi.stubGlobal('confirm', confirm);
  store = { ...buckets('reddit', { a: Date.now() - DAY, b: Date.now() - DAY }), ...buckets('wykop', { 'link-1': Date.now() - DAY }) };
  const before = { ...store };
  await open();
  await loaded();

  await click('Clear history');
  await vi.waitFor(() => expect(shownText()).toContain('Delete 3 seen posts?'));

  expect(button('Delete')).toBeDefined();
  expect(button('Cancel')).toBeDefined();
  expect(button('Clear history')).toBeUndefined();
  expect(store).toEqual(before);
  expect(confirm).not.toHaveBeenCalled();
});

it('restores Clear history and keeps every key if Cancel is clicked', async () => {
  store = { ...buckets('reddit', { a: Date.now() - DAY, b: Date.now() - DAY }), ...buckets('wykop', { 'link-1': Date.now() - DAY }) };
  const before = { ...store };
  await open();
  await loaded();

  await click('Clear history');
  await click('Cancel');

  await vi.waitFor(() => expect(button('Clear history')).toBeDefined());
  expect(button('Delete')).toBeUndefined();
  expect(shownText()).not.toContain('seen posts?');
  expect(store).toEqual(before);
});

it('removes every seen record and no setting and shows zero counts if Delete is clicked', async () => {
  store = {
    ...buckets('reddit', { a: Date.now() - DAY }),
    ...buckets('wykop', { 'link-1': Date.now() - DAY }),
    ...buckets('x', { 9: Date.now() - 40 * DAY }),
    'seen:reddit:t3_legacy': Date.now() - 40 * DAY,
    'setting:debug': true,
    'setting:enabled:x': false,
  };
  await open();
  await loaded();

  await click('Clear history');
  await click('Delete');

  await vi.waitFor(() => expect(shownText()).toContain('History cleared.'));
  expect(store).toEqual({ 'setting:debug': true, 'setting:enabled:x': false });
  expect(counts()).toEqual(['0', '0', '0']);
  expect(button('Clear history')?.disabled).toBe(true);
});

it('keeps a seen record written after Delete resolved and counts it on the next popup open', async () => {
  store = buckets('reddit', { a: Date.now() - DAY });
  await open();
  await loaded();
  await click('Clear history');
  await click('Delete');
  await vi.waitFor(() => expect(shownText()).toContain('History cleared.'));

  const today = `seen:reddit:${dayOf(Date.now())}`;
  store[today] = { t3_z: Date.now() };
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(store).toHaveProperty([today, 't3_z']);

  await open();
  await loaded();
  expect(count('Reddit')).toBe('1');
});

it('shows an error, reads the counts again and enables Clear history if the removal fails', async () => {
  store = { ...buckets('reddit', { a: Date.now() - DAY, b: Date.now() - DAY }), ...buckets('wykop', { 'link-1': Date.now() - DAY }) };
  local.remove.mockImplementation(async (keys: string | string[]) => {
    delete store[[keys].flat()[0]];
    throw new Error('remove failed');
  });
  await open();
  await loaded();

  await click('Clear history');
  await click('Delete');

  await vi.waitFor(() => expect(shownText()).toContain('Could not clear history.'));
  await vi.waitFor(() => expect(counts()).toEqual([String(seen('reddit')), String(seen('wykop')), '0']));
  expect(button('Clear history')?.disabled).toBe(false);
});

const NOTICE = 'PureFeed needs access to Reddit, Wykop and X.';
const REQUEST_ERROR = 'Could not request access.';
const ORIGINS = ['https://www.reddit.com/*', 'https://wykop.pl/*', 'https://x.com/*'];

type Contains = (permissions: { origins?: string[] }) => Promise<boolean>;
type Request = (permissions: { origins?: string[] }) => Promise<boolean>;

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const withAccess = (contains: Mock<Contains>, request: Mock<Request> = vi.fn(async () => true), global = 'chrome') => {
  vi.stubGlobal(global, {
    runtime: runtime(),
    storage: { local, onChanged: { addListener: () => undefined } },
    permissions: { contains, request },
  });
  return { contains, request };
};
const at = (s: string) =>
  [...document.body.querySelectorAll('*')]
    .filter((el) => shown(el) && text(el).includes(s))
    .find((el) => ![...el.children].some((c) => text(c).includes(s)));
const precedes = (a: Node | undefined, b: Node | null | undefined) =>
  Boolean(a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
const noticeShown = () => shownText().includes(NOTICE);

it('should show the access notice and an enabled Grant access above the platform table if access is missing', async () => {
  withAccess(vi.fn(async () => false));
  await open();

  await vi.waitFor(() => expect(noticeShown()).toBe(true));
  expect(button('Grant access')?.disabled).toBe(false);
  expect(precedes(at(NOTICE), document.querySelector('table'))).toBe(true);
  expect(precedes(button('Grant access'), document.querySelector('table'))).toBe(true);
});

it('should check access once for exactly the Reddit, Wykop and X origins if the popup opens', async () => {
  const { contains } = withAccess(vi.fn(async () => false));
  await open();
  await loaded();

  await vi.waitFor(() => expect(contains).toHaveBeenCalledTimes(1));
  expect(contains).toHaveBeenCalledWith({ origins: ORIGINS });
});

it('should show no access notice and no Grant access if access is granted', async () => {
  const { contains } = withAccess(vi.fn(async () => true));
  await open();
  await loaded();

  await vi.waitFor(() => expect(contains).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(noticeShown()).toBe(false);
  expect(button('Grant access')).toBeUndefined();
});

it('should show no access notice and load the rest of the popup until the access check resolves', async () => {
  const check = deferred<boolean>();
  withAccess(vi.fn(() => check.promise));
  store = buckets('reddit', { t3_a: Date.now() - DAY });
  await open();
  await loaded();

  expect(noticeShown()).toBe(false);
  expect(button('Grant access')).toBeUndefined();
  expect(counts()).toEqual(['1', '0', '0']);
  expect(controls().map((c) => c?.disabled)).toEqual([false, false, false, false, false]);

  check.resolve(false);
  await vi.waitFor(() => expect(noticeShown()).toBe(true));
});

it('should show no access notice and keep Clear history working if the access check rejects', async () => {
  const { contains } = withAccess(vi.fn(async () => Promise.reject(new Error('contains failed'))));
  store = { ...buckets('reddit', { a: Date.now() - DAY }), 'setting:debug': true };
  await open();
  await loaded();

  await vi.waitFor(() => expect(contains).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(noticeShown()).toBe(false);
  expect(button('Grant access')).toBeUndefined();
  expect(shownText()).not.toContain('Could not');

  await click('Clear history');
  await click('Delete');
  await vi.waitFor(() => expect(store).toEqual({ 'setting:debug': true }));
});

it('should show no access notice and no uncaught error if the access check throws synchronously', async () => {
  const { contains } = withAccess(
    vi.fn(() => {
      throw new Error('contains threw');
    }),
  );
  store = buckets('wykop', { 'link-1': Date.now() - DAY });
  await open();
  await loaded();

  await vi.waitFor(() => expect(contains).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(noticeShown()).toBe(false);
  expect(button('Grant access')).toBeUndefined();
  expect(counts()).toEqual(['0', '1', '0']);
});

it('should show the access notice with an enabled Grant access next to the read error if access is missing and the storage read fails', async () => {
  withAccess(vi.fn(async () => false));
  local.get.mockRejectedValue(new Error('read failed'));
  await open();

  await vi.waitFor(() => expect(shownText()).toContain('Could not read history.'));
  await vi.waitFor(() => expect(noticeShown()).toBe(true));
  expect(button('Grant access')?.disabled).toBe(false);
  expect(controls().map((c) => c?.disabled)).toEqual([true, true, true, true, true]);
});

it('should request access for the 3 origins within the click and disable Grant access if Grant access is clicked', async () => {
  const pending = deferred<boolean>();
  const { request } = withAccess(
    vi.fn(async () => false),
    vi.fn(() => pending.promise),
  );
  await open();
  await vi.waitFor(() => expect(button('Grant access')?.disabled).toBe(false));

  button('Grant access')?.click();

  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith({ origins: ORIGINS });
  await vi.waitFor(() => expect(button('Grant access')?.disabled).toBe(true));
  expect(noticeShown()).toBe(true);
});

it('should send no second request if Grant access is clicked again while the request is pending', async () => {
  const pending = deferred<boolean>();
  const { request } = withAccess(
    vi.fn(async () => false),
    vi.fn(() => pending.promise),
  );
  await open();
  await click('Grant access');
  await vi.waitFor(() => expect(button('Grant access')?.disabled).toBe(true));

  button('Grant access')?.click();
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(request).toHaveBeenCalledTimes(1);
});

it('should hide the access notice within 1 s and on the next popup open if the request resolves true', async () => {
  let granted = false;
  withAccess(
    vi.fn(async () => granted),
    vi.fn(async () => {
      granted = true;
      return true;
    }),
  );
  await open();
  await click('Grant access');

  await vi.waitFor(
    () => {
      expect(noticeShown()).toBe(false);
      expect(button('Grant access')).toBeUndefined();
    },
    { timeout: 1000 },
  );

  await open();
  await loaded();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(noticeShown()).toBe(false);
  expect(button('Grant access')).toBeUndefined();
});

it('should keep the notice, enable Grant access and change no storage key if the request resolves false', async () => {
  const answer = deferred<boolean>();
  withAccess(
    vi.fn(async () => false),
    vi.fn(() => answer.promise),
  );
  store = { 'setting:debug': true };
  await open();
  await loaded();
  await click('Grant access');
  await vi.waitFor(() => expect(button('Grant access')?.disabled).toBe(true));

  answer.resolve(false);

  await vi.waitFor(() => expect(button('Grant access')?.disabled).toBe(false));
  expect(noticeShown()).toBe(true);
  expect(shownText()).not.toContain(REQUEST_ERROR);
  expect(store).toEqual({ 'setting:debug': true });
});

it('should enable Grant access and show the request error under it if the request rejects', async () => {
  const answer = deferred<boolean>();
  withAccess(
    vi.fn(async () => false),
    vi.fn(() => answer.promise),
  );
  await open();
  await click('Grant access');
  await vi.waitFor(() => expect(button('Grant access')?.disabled).toBe(true));

  answer.reject(new Error('request failed'));

  await vi.waitFor(() => expect(shownText()).toContain(REQUEST_ERROR));
  expect(button('Grant access')?.disabled).toBe(false);
  expect(noticeShown()).toBe(true);
  expect(precedes(button('Grant access'), at(REQUEST_ERROR))).toBe(true);
});

it('should remove the notice, Grant access and the request error within 1 s if a retry after an error resolves true', async () => {
  const request = vi.fn<Request>().mockRejectedValueOnce(new Error('request failed')).mockResolvedValueOnce(true);
  withAccess(
    vi.fn(async () => false),
    request,
  );
  await open();
  await click('Grant access');
  await vi.waitFor(() => expect(shownText()).toContain(REQUEST_ERROR));

  await click('Grant access');

  await vi.waitFor(
    () => {
      expect(noticeShown()).toBe(false);
      expect(button('Grant access')).toBeUndefined();
      expect(shownText()).not.toContain(REQUEST_ERROR);
    },
    { timeout: 1000 },
  );
});

it('should show the access notice through the browser global the same way as through chrome if access is missing', async () => {
  vi.stubGlobal('chrome', undefined);
  withAccess(
    vi.fn(async () => false),
    vi.fn(async () => true),
    'browser',
  );
  await open();

  await vi.waitFor(() => expect(noticeShown()).toBe(true));
  expect(button('Grant access')?.disabled).toBe(false);
});

it('should read only the 31 day buckets of each platform and the 10 settings in one storage read if the popup opens', async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 16, 12), toFake: ['Date'] });
  store = { ...buckets('reddit', { t3_a: Date.now() - DAY }), 'seen:wykop:link-1': Date.now() - DAY };
  await open();
  await loaded();

  const days = Array.from({ length: 31 }, (_, i) => dayOf(Date.UTC(2026, 10, 16) + i * DAY));
  const expected = [
    ...['reddit', 'wykop', 'x'].flatMap((site) => days.map((day) => `seen:${site}:${day}`)),
    'setting:debug',
    'setting:enabled:reddit',
    'setting:enabled:wykop',
    'setting:enabled:x',
    'setting:allow:reddit',
    'setting:allow:wykop',
    'setting:allow:x',
    'setting:selector:reddit',
    'setting:selector:wykop',
    'setting:selector:x',
  ];
  const keys = local.get.mock.calls[0]?.[0];
  expect(local.get).toHaveBeenCalledTimes(1);
  expect(Array.isArray(keys) ? [...keys].sort() : keys).toEqual(expected.sort());
});

it('should count only entries younger than 30 days per platform if day buckets hold fresh and expired entries', async () => {
  const now = Date.now();
  store = {
    ...buckets('reddit', { t3_a: now - DAY, t3_b: now - 10 * DAY, t3_c: now - 29 * DAY, t3_old: now - 30 * DAY }),
    ...buckets('wykop', { 'link-1': now - DAY, 'entry-2': now - 2 * DAY }),
  };
  await open();
  await loaded();

  expect(counts()).toEqual(['3', '2', '0']);
});

it('should count a post once if its ID is in 2 day buckets of the platform', async () => {
  const now = Date.now();
  store = {
    [`seen:reddit:${dayOf(now - 20 * DAY)}`]: { t3_a: now - 20 * DAY },
    [`seen:reddit:${dayOf(now - DAY)}`]: { t3_a: now - DAY },
  };
  await open();
  await loaded();

  expect(counts()).toEqual(['1', '0', '0']);
});

it('should count only valid entries if a day bucket is not an object or an entry time is not a number', async () => {
  const now = Date.now();
  store = { [`seen:reddit:${dayOf(now)}`]: 'x', [`seen:reddit:${dayOf(now - DAY)}`]: { t3_a: 'bad', t3_b: now - DAY } };
  await open();
  await loaded();

  expect(counts()).toEqual(['1', '0', '0']);
  expect(shownText()).not.toContain('Could not');
});

it('should write only setting keys and remove no key from the popup if toggles, debug mode and Clear history are used', async () => {
  send.mockImplementation(() => new Promise(() => undefined));
  store = buckets('reddit', { t3_a: Date.now() - DAY });
  await open();
  await loaded();

  toggle('Wykop')?.click();
  debugBox()?.click();
  await click('Clear history');
  await click('Delete');
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(store).toMatchObject({ 'setting:enabled:wykop': false, 'setting:debug': true });
  expect(local.set.mock.calls.flatMap(([items]) => Object.keys(items)).filter((key) => !key.startsWith('setting:'))).toEqual([]);
  expect(local.remove).not.toHaveBeenCalled();
});

it('should show the clear error and read the counts again if the clear request rejects', async () => {
  const now = Date.now();
  store = buckets('reddit', { a: now - DAY, b: now - DAY });
  await open();
  await loaded();
  expect(counts()).toEqual(['2', '0', '0']);

  send.mockRejectedValue(new Error('Receiving end does not exist.'));
  Object.assign(store, buckets('wykop', { 'link-1': now - DAY }));
  await click('Clear history');
  await click('Delete');

  await vi.waitFor(() => expect(shownText()).toContain('Could not clear history.'));
  await vi.waitFor(() => expect(counts()).toEqual(['2', '1', '0']));
  expect(button('Clear history')?.disabled).toBe(false);
});

it('should show the same counts as before the migration if the background migrated legacy seen records', async () => {
  const now = Date.now();
  store = {
    'seen:reddit:t3_a': now - DAY,
    'seen:reddit:t3_b': now - 10 * DAY,
    'seen:reddit:t3_c': now - 29 * DAY,
    'seen:reddit:t3_old': now - 31 * DAY,
    'seen:wykop:link-1': now - DAY,
    'seen:wykop:entry-2': now - 2 * DAY,
    'setting:debug': true,
  };
  await sweepInBackground();
  await open();
  await loaded();

  expect(counts()).toEqual(['3', '2', '0']);
});

it('should show the default allowed paths per platform if no list is stored and the stored list otherwise', async () => {
  store = { 'setting:allow:reddit': ['^/r/', 'sort=new'], 'setting:allow:x': [] };
  await open();
  await loaded();

  await vi.waitFor(() => expect(patterns('Reddit').map((input) => input.value)).toEqual(['^/r/', 'sort=new']));
  expect(patterns('Wykop').map((input) => input.value)).toEqual(['^/(strona/\\d+/?)?(\\?|$)', '^/wykopalisko', '^/hity', '^/mikroblog']);
  expect(patterns('X')).toEqual([]);
});

it('should save the non-empty allowed paths of a platform at once if one is added, typed or removed', async () => {
  store = { 'setting:allow:wykop': ['^/tag/'] };
  await open();
  await loaded();

  await click('Add allowed path on Wykop');
  await vi.waitFor(() => expect(patterns('Wykop').map((input) => input.value)).toEqual(['^/tag/', '']));
  expect(document.activeElement).toBe(patterns('Wykop')[1]);
  expect(store['setting:allow:wykop']).toEqual(['^/tag/']);

  type(patterns('Wykop')[1], '^/mikroblog/');
  await vi.waitFor(() => expect(store['setting:allow:wykop']).toEqual(['^/tag/', '^/mikroblog/']));

  button('Remove allowed path on Wykop')?.click();
  await vi.waitFor(() => expect(store['setting:allow:wykop']).toEqual(['^/mikroblog/']));
  button('Remove allowed path on Wykop')?.click();
  await vi.waitFor(() => expect(store['setting:allow:wykop']).toEqual([]));
  expect(Object.keys(store).filter((key) => key.startsWith('setting:allow:'))).toEqual(['setting:allow:wykop']);
});

it('should flag an invalid allowed path and flag it no more once it is valid', async () => {
  store = { 'setting:allow:x': [] };
  await open();
  await loaded();

  await click('Add allowed path on X');
  await vi.waitFor(() => expect(patterns('X')).toHaveLength(1));
  type(patterns('X')[0], '(');
  await vi.waitFor(() => expect(patterns('X')[0].getAttribute('aria-invalid')).toBe('true'));
  expect(patterns('X')[0].title).toBe('Invalid regular expression');
  expect(shownText()).toContain('Invalid regular expression');

  type(patterns('X')[0], '(a)');
  await vi.waitFor(() => expect(patterns('X')[0].getAttribute('aria-invalid')).toBe('false'));
  expect(shownText()).not.toContain('Invalid regular expression');
});

it('should show the default post selector per platform if none is stored, save a typed one at once and flag an invalid one', async () => {
  store = { 'setting:selector:x': 'div.tweet' };
  await open();
  await loaded();

  await vi.waitFor(() => expect(field('Post selector on X')[0]?.value).toBe('div.tweet'));
  expect(field('Post selector on Reddit')[0].value).toBe('shreddit-post[id^="t3_"]');

  type(field('Post selector on Reddit')[0], 'article[');
  await vi.waitFor(() => expect(store['setting:selector:reddit']).toBe('article['));
  await vi.waitFor(() => expect(field('Post selector on Reddit')[0].getAttribute('aria-invalid')).toBe('true'));
  expect(shownText()).toContain('Invalid CSS selector');

  type(field('Post selector on Reddit')[0], 'article');
  await vi.waitFor(() => expect(store['setting:selector:reddit']).toBe('article'));
  expect(shownText()).not.toContain('Invalid CSS selector');
});

it('should save the selector of an allowed path with its path and keep a path without a selector as text', async () => {
  store = { 'setting:allow:wykop': ['^/hity', { path: '^/mikroblog', selector: 'li.entry' }] };
  await open();
  await loaded();

  await vi.waitFor(() => expect(field('Selector for allowed path on Wykop').map((input) => input.value)).toEqual(['', 'li.entry']));
  type(field('Selector for allowed path on Wykop')[0], 'div.hit');

  await vi.waitFor(() =>
    expect(store['setting:allow:wykop']).toEqual([
      { path: '^/hity', selector: 'div.hit' },
      { path: '^/mikroblog', selector: 'li.entry' },
    ]),
  );
});
