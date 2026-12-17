import { afterEach, beforeEach, expect, it, type Mock, vi } from 'vitest';
import { isMarkedCount, seenPost } from '../shared/messages.ts';
import { start } from './runtime.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 16);
const VIEWPORT = 1000;

type Keys = null | undefined | string | string[] | Record<string, unknown>;
type Changes = Record<string, { newValue?: unknown; oldValue?: unknown }>;

const RealMutationObserver = globalThis.MutationObserver;
let observers: MutationObserver[];
let store: Record<string, unknown>;
let local: {
  get: Mock<(keys?: Keys) => Promise<Record<string, unknown>>>;
  set: Mock<(items: Record<string, unknown>) => Promise<void>>;
  remove: Mock<(keys: string | string[]) => Promise<void>>;
};
let onIntersect: (entries: unknown[]) => void;
let listeners: Array<(changes: Changes, area: string) => void>;
let installed: Array<(details: unknown) => void>;
let sent: Mock<(message: unknown) => Promise<unknown>>;

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const pick = (keys: Keys): Record<string, unknown> => {
  if (keys === null || keys === undefined) return copy(store);
  if (typeof keys === 'string' || Array.isArray(keys))
    return copy(
      Object.fromEntries(
        [keys]
          .flat()
          .filter((k) => k in store)
          .map((k) => [k, store[k]]),
      ),
    );
  return { ...keys, ...pick(Object.keys(keys)) };
};
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);
const buckets = (site: string, entries: Record<string, number>) => {
  const out: Record<string, Record<string, number>> = {};
  for (const [id, at] of Object.entries(entries)) {
    out[`seen:${site}:${dayOf(at)}`] ??= {};
    out[`seen:${site}:${dayOf(at)}`][id] = at;
  }
  return out;
};
const windowDays = (from: number) => Array.from({ length: 31 }, (_, i) => dayOf(from + i * DAY));
const isLegacy = (key: string) => /^seen:[^:]+:/.test(key) && !/^seen:[^:]+:\d{4}-\d{2}-\d{2}$/.test(key);
const onChanged = (changes: Changes, area: string) => {
  for (const cb of listeners) cb(changes, area);
};
const messages = () => sent.mock.calls.map(([message]) => message);
const badge = () => messages().filter(isMarkedCount).at(-1)?.count;
const seenSent = () => messages().filter((message) => !isMarkedCount(message));
const marked = () => [...document.querySelectorAll('.purefeed-seen')].map((el) => el.querySelector('shreddit-post')?.id);
const append = (...ids: string[]) =>
  document.body.insertAdjacentHTML('beforeend', ids.map((id) => `<article><shreddit-post id="${id}"></shreddit-post></article>`).join(''));

const show = (el: Element, ratio: number, height = 100) =>
  onIntersect([
    { target: el, isIntersecting: ratio > 0, intersectionRatio: ratio, intersectionRect: { height }, rootBounds: { height: VIEWPORT } },
  ]);
const post = (id: string) => document.querySelector(`article:has(#${id})`) as HTMLElement;
const feed = (...ids: string[]) => {
  document.body.innerHTML = ids.map((id) => `<article><shreddit-post id="${id}"></shreddit-post></article>`).join('');
};
const sweepInBackground = async () => {
  vi.resetModules();
  installed = [];
  await import('../background/main.ts');
  for (const cb of installed) cb({ reason: 'update' });
  await vi.waitFor(() => expect(Object.keys(store).filter(isLegacy)).toEqual([]));
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  store = {};
  listeners = [];
  installed = [];
  observers = [];
  vi.stubGlobal(
    'MutationObserver',
    class extends RealMutationObserver {
      constructor(cb: MutationCallback) {
        super(cb);
        observers.push(this);
      }
    },
  );
  sent = vi.fn(async () => undefined);
  local = {
    get: vi.fn(async (keys?: Keys) => pick(keys)),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, copy(items));
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const k of [keys].flat()) delete store[k];
    }),
  };
  vi.stubGlobal('chrome', {
    runtime: {
      sendMessage: sent,
      onMessage: { addListener: () => undefined },
      onInstalled: {
        addListener: (cb: (details: unknown) => void) => {
          installed.push(cb);
        },
      },
      onStartup: { addListener: () => undefined },
    },
    storage: {
      local,
      onChanged: {
        addListener: (cb: (typeof listeners)[number]) => {
          listeners.push(cb);
        },
      },
    },
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (entries: unknown[]) => void) {
        onIntersect = cb;
      }
      observe() {}
    },
  );
});

afterEach(() => {
  for (const o of observers) o.disconnect();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.documentElement.className = '';
  history.replaceState(null, '', '/');
});

it('records a post after 1 s at half visible or half the viewport, not after a shorter look', async () => {
  feed('t3_half', 't3_tall', 't3_glance');
  await start('reddit');

  show(post('t3_half'), 0.5);
  show(post('t3_tall'), 0.2, 500);
  show(post('t3_glance'), 0.9);
  vi.advanceTimersByTime(900);
  show(post('t3_glance'), 0);
  vi.advanceTimersByTime(100);

  expect(seenSent()).toEqual([seenPost('reddit', 't3_half', NOW + 1000), seenPost('reddit', 't3_tall', NOW + 1000)]);
});

it('outlines only posts seen on an earlier page load, also posts added later', async () => {
  store = buckets('reddit', { t3_old: NOW - DAY, t3_late: NOW - DAY });
  feed('t3_old', 't3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  vi.advanceTimersByTime(1000);
  document.body.insertAdjacentHTML('beforeend', '<article><shreddit-post id="t3_late"></shreddit-post></article>');
  await vi.advanceTimersByTimeAsync(200);

  expect([...document.querySelectorAll('.purefeed-seen')].map((el) => el.querySelector('shreddit-post')?.id)).toEqual(['t3_old', 't3_late']);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_new', NOW + 1000)]);
});

it('does not outline posts seen 30 days ago or more and changes no storage key', async () => {
  store = buckets('reddit', { t3_expired: NOW - 30 * DAY, t3_fresh: NOW - 29 * DAY });
  const before = copy(store);
  feed('t3_expired', 't3_fresh');
  await start('reddit');

  expect(store).toEqual(before);
  expect(post('t3_expired').classList.contains('purefeed-seen')).toBe(false);
  expect(post('t3_fresh').classList.contains('purefeed-seen')).toBe(true);
});

it('turns debug mode on from storage and switches it when the setting changes', async () => {
  const debug = () => document.documentElement.classList.contains('purefeed-debug');
  store = { 'setting:debug': true };
  feed();
  await start('reddit');
  expect(debug()).toBe(true);

  onChanged({ 'setting:debug': { newValue: false } }, 'local');
  expect(debug()).toBe(false);
  onChanged({ 'setting:debug': { newValue: true } }, 'sync');
  expect(debug()).toBe(false);
  onChanged({ 'setting:debug': { newValue: true } }, 'local');
  expect(debug()).toBe(true);
});

it('does not mark, record or count posts if the platform is turned off at page load', async () => {
  store = { 'setting:enabled:reddit': false, ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old', 't3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);

  expect(marked()).toEqual([]);
  expect(seenSent()).toEqual([]);
  expect(badge()).toBe(0);

  onChanged({ 'setting:enabled:reddit': { oldValue: false, newValue: true } }, 'local');
  show(post('t3_new'), 0);
  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_new', NOW + 2000)]);
});

it('unmarks every post and clears the count within 1 s if the platform is turned off in an open tab', async () => {
  store = { 'setting:debug': true, ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old');
  await start('reddit');
  expect(marked()).toEqual(['t3_old']);

  onChanged({ 'setting:enabled:reddit': { oldValue: true, newValue: false } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);

  expect(marked()).toEqual([]);
  expect(badge()).toBe(0);
});

it('does not record a post if the platform is turned off while its 1 s dwell timer runs', async () => {
  feed('t3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  vi.advanceTimersByTime(900);
  onChanged({ 'setting:enabled:reddit': { newValue: false } }, 'local');
  await vi.advanceTimersByTimeAsync(200);

  expect(seenSent()).toEqual([]);

  onChanged({ 'setting:enabled:reddit': { newValue: true } }, 'local');
  show(post('t3_new'), 0);
  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_new', NOW + 2100)]);
});

it('marks posts seen on an earlier page load and records again if the platform is turned on in an open tab', async () => {
  store = { 'setting:enabled:reddit': false, ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old', 't3_new');
  await start('reddit');
  expect(marked()).toEqual([]);

  onChanged({ 'setting:enabled:reddit': { oldValue: false, newValue: true } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_old']);
  expect(badge()).toBe(1);

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_new', NOW + 2000)]);
  expect(marked()).toEqual(['t3_old']);
});

it('keeps marks, count and recording if another platform is turned off or the setting changes outside storage.local', async () => {
  store = buckets('reddit', { t3_a: NOW - DAY, t3_b: NOW - DAY });
  feed('t3_a', 't3_b', 't3_c');
  await start('reddit');

  onChanged({ 'setting:enabled:x': { newValue: false } }, 'local');
  onChanged({ 'setting:enabled:reddit': { newValue: false } }, 'sync');
  onChanged({ [`seen:wykop:${dayOf(NOW - DAY)}`]: { oldValue: { 'link-1': NOW - DAY } } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_a', 't3_b']);
  expect(badge()).toBe(2);

  show(post('t3_c'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_c', NOW + 2000)]);
});

it('unmarks a post within 1 s and records it again if its seen record is removed from storage', async () => {
  store = buckets('reddit', { t3_old: NOW - DAY });
  const key = `seen:reddit:${dayOf(NOW - DAY)}`;
  feed('t3_old');
  await start('reddit');
  expect(badge()).toBe(1);

  delete store[key];
  onChanged({ [key]: { oldValue: { t3_old: NOW - DAY } } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual([]);
  expect(badge()).toBe(0);

  show(post('t3_old'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_old', NOW + 2000)]);
});

it.each([false, true])('reports the number of marked posts if debug mode is %s', async (debug) => {
  store = { 'setting:debug': debug, ...buckets('reddit', { t3_a: NOW - DAY, t3_b: NOW - DAY }) };
  feed('t3_a', 't3_b', 't3_c');
  await start('reddit');

  expect(badge()).toBe(2);
});

it('counts distinct marked post IDs of the page load, also posts removed from the DOM later', async () => {
  store = buckets('reddit', { t3_a: NOW - DAY, t3_b: NOW - DAY });
  feed('t3_a');
  await start('reddit');

  post('t3_a').remove();
  append('t3_b', 't3_b');
  await vi.advanceTimersByTimeAsync(200);

  expect(badge()).toBe(2);
});

it('marks a post added by infinite scroll before the browser paints it', async () => {
  store = buckets('reddit', { t3_late: NOW - DAY });
  feed('t3_new');
  await start('reddit');

  append('t3_late');
  await Promise.resolve();

  expect(marked()).toEqual(['t3_late']);
});

it('reports the new count within 1 s if a post added by infinite scroll gets marked', async () => {
  store = buckets('reddit', { t3_late: NOW - DAY });
  feed('t3_new');
  await start('reddit');

  append('t3_late');
  await vi.advanceTimersByTimeAsync(999);

  expect(badge()).toBe(1);
});

it('should read only the 31 day buckets of its platform and its 4 settings in one storage read if the page loads', async () => {
  vi.setSystemTime(Date.UTC(2026, 11, 16, 12));
  store = {
    ...buckets('reddit', { t3_a: NOW - DAY }),
    ...buckets('wykop', { 'link-1': NOW - DAY }),
    ...buckets('x', { 9: NOW - DAY }),
    'seen:reddit:t3_legacy': NOW - DAY,
    'seen:x:8': NOW - DAY,
  };
  feed('t3_a');
  await start('reddit');

  const keys = local.get.mock.calls[0]?.[0];
  expect(local.get).toHaveBeenCalledTimes(1);
  expect(Array.isArray(keys) ? [...keys].sort() : keys).toEqual(
    [
      ...windowDays(Date.UTC(2026, 10, 16)).map((day) => `seen:reddit:${day}`),
      'setting:debug',
      'setting:enabled:reddit',
      'setting:allow:reddit',
      'setting:selector:reddit',
    ].sort(),
  );
});

it('should mark a post seen less than 30 days ago and not a post seen exactly 30 days ago if the page loads', async () => {
  store = buckets('reddit', { t3_old: NOW - 30 * DAY, t3_fresh: NOW - 30 * DAY + 1 });
  feed('t3_old', 't3_fresh');
  await start('reddit');

  expect(marked()).toEqual(['t3_fresh']);
  expect(badge()).toBe(1);
});

it('should mark a post once if its ID is in 2 day buckets of the platform', async () => {
  store = {
    [`seen:reddit:${dayOf(NOW - 20 * DAY)}`]: { t3_a: NOW - 20 * DAY },
    [`seen:reddit:${dayOf(NOW - DAY)}`]: { t3_a: NOW - DAY },
  };
  feed('t3_a', 't3_b');
  await start('reddit');

  expect(marked()).toEqual(['t3_a']);
  expect(badge()).toBe(1);
});

it('should mark only valid entries and load without error if a day bucket is not an object or an entry time is not a number', async () => {
  store = { 'seen:reddit:2026-12-16': 'x', 'seen:reddit:2026-12-15': { t3_a: 'bad', t3_b: NOW - DAY } };
  feed('t3_a', 't3_b');
  await start('reddit');

  expect(marked()).toEqual(['t3_b']);
  expect(badge()).toBe(1);
});

it('should send each recorded post to the background and write or remove no storage key if 2 posts are recorded', async () => {
  store = { 'seen:reddit:t3_legacy': NOW - 40 * DAY, ...buckets('reddit', { t3_x: NOW - 30 * DAY }) };
  feed('t3_a', 't3_b');
  await start('reddit');

  show(post('t3_a'), 1);
  show(post('t3_b'), 1);
  await vi.advanceTimersByTimeAsync(1000);

  expect(seenSent()).toEqual([seenPost('reddit', 't3_a', NOW + 1000), seenPost('reddit', 't3_b', NOW + 1000)]);
  expect(local.set).not.toHaveBeenCalled();
  expect(local.remove).not.toHaveBeenCalled();
});

it('should send no second seen message and raise no error if the seen message send rejects and the post shows again', async () => {
  sent.mockImplementation(async (message: unknown) => {
    if (!isMarkedCount(message)) throw new Error('Receiving end does not exist.');
  });
  feed('t3_a');
  await start('reddit');

  show(post('t3_a'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  show(post('t3_a'), 0);
  show(post('t3_a'), 1);
  await vi.advanceTimersByTimeAsync(1000);

  expect(seenSent()).toEqual([seenPost('reddit', 't3_a', NOW + 1000)]);
});

it('should unmark every post and report 0 within 1 s if the day buckets of the platform are removed', async () => {
  store = buckets('reddit', { t3_a: NOW - DAY, t3_b: NOW - 2 * DAY });
  const removed = copy(store);
  feed('t3_a', 't3_b');
  await start('reddit');
  expect(marked()).toEqual(['t3_a', 't3_b']);

  store = {};
  onChanged(Object.fromEntries(Object.entries(removed).map(([key, oldValue]) => [key, { oldValue }])), 'local');
  await vi.advanceTimersByTimeAsync(1000);

  expect(marked()).toEqual([]);
  expect(badge()).toBe(0);
});

it('should unmark only posts with no entry left within 1 s if one day bucket of the platform is removed', async () => {
  const b1 = `seen:reddit:${dayOf(NOW - DAY)}`;
  const b2 = `seen:reddit:${dayOf(NOW - 2 * DAY)}`;
  store = { [b1]: { t3_a: NOW - DAY, t3_b: NOW - DAY }, [b2]: { t3_a: NOW - 2 * DAY } };
  feed('t3_a', 't3_b');
  await start('reddit');
  expect(marked()).toEqual(['t3_a', 't3_b']);

  const oldValue = store[b1];
  delete store[b1];
  onChanged({ [b1]: { oldValue } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);

  expect(marked()).toEqual(['t3_a']);
  expect(badge()).toBe(1);
});

it('should mark the same posts as before the migration if the background migrated legacy seen records', async () => {
  store = {
    'seen:reddit:t3_a': NOW - DAY,
    'seen:reddit:t3_b': NOW - 10 * DAY,
    'seen:reddit:t3_c': NOW - 29 * DAY,
    'seen:reddit:t3_old': NOW - 31 * DAY,
    'seen:wykop:link-1': NOW - DAY,
    'seen:wykop:entry-2': NOW - 2 * DAY,
  };
  await sweepInBackground();
  feed('t3_a', 't3_b', 't3_c', 't3_old', 't3_new');
  await start('reddit');

  expect(marked()).toEqual(['t3_a', 't3_b', 't3_c']);
  expect(badge()).toBe(3);
});

it('should not mark, record or count posts if the path and query match no allowed pattern and skip an invalid pattern', async () => {
  history.replaceState(null, '', '/r/typescript/?sort=new');
  store = { 'setting:allow:reddit': ['(', '^/r/popular/'], ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old', 't3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);

  expect(marked()).toEqual([]);
  expect(seenSent()).toEqual([]);
  expect(badge()).toBe(0);
});

it('should mark and record posts if an allowed pattern matches the path and query, and on every path if the list is empty', async () => {
  history.replaceState(null, '', '/r/typescript/?sort=new');
  store = { 'setting:allow:reddit': ['^/r/popular/', 'sort=new'], ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old', 't3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_old']);
  expect(seenSent()).toEqual([seenPost('reddit', 't3_new', NOW + 1000)]);

  history.replaceState(null, '', '/user/someone/');
  onChanged({ 'setting:allow:reddit': { newValue: [] } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_old']);
});

it.each([
  ['reddit', '/', true],
  ['reddit', '/?feed=home', true],
  ['reddit', '/best/', true],
  ['reddit', '/r/popular/', true],
  ['reddit', '/r/all/', true],
  ['reddit', '/r/typescript/', false],
  ['reddit', '/user/someone/', false],
  ['wykop', '/', true],
  ['wykop', '/strona/2', true],
  ['wykop', '/wykopalisko', true],
  ['wykop', '/hity/tygodnia', true],
  ['wykop', '/mikroblog/strona/2', true],
  ['wykop', '/tag/polska', false],
  ['wykop', '/ludzie/someone', false],
  ['x', '/home', true],
  ['x', '/NASA', false],
  ['x', '/hashtag/news', false],
] as const)('should apply the default allowed paths of %s to %s: %s if no list is stored', async (site, path, isAllowed) => {
  history.replaceState(null, '', path);
  const old: Record<string, string> = { reddit: 't3_old', wykop: 'link-1', x: '1' };
  store = buckets(site, { [old[site]]: NOW - DAY });
  document.body.innerHTML = {
    reddit: '<article><shreddit-post id="t3_old"></shreddit-post></article>',
    wykop: '<section class="link-block" id="link-1"></section>',
    x: '<article><a id="x-time" href="/NASA/status/1"><time></time></a></article>',
  }[site];
  await start(site);

  expect(badge()).toBe(isAllowed ? 1 : 0);
});

it('should unmark posts and stop recording within 1 s after in-app navigation to a path no allowed pattern matches, and mark again after navigation back', async () => {
  store = { 'setting:allow:reddit': ['^/$'], ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old');
  await start('reddit');
  expect(marked()).toEqual(['t3_old']);

  history.pushState(null, '', '/r/typescript/');
  append('t3_new');
  await vi.advanceTimersByTimeAsync(200);
  expect(marked()).toEqual([]);
  expect(badge()).toBe(0);

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(seenSent()).toEqual([]);

  history.pushState(null, '', '/');
  append('t3_other');
  await vi.advanceTimersByTimeAsync(200);
  expect(marked()).toEqual(['t3_old']);
  expect(badge()).toBe(1);
});

it('should unmark posts within 1 s if an allowed list not matching the open page is saved', async () => {
  history.replaceState(null, '', '/r/typescript/');
  store = { 'setting:allow:reddit': ['^/r/'], ...buckets('reddit', { t3_old: NOW - DAY }) };
  feed('t3_old');
  await start('reddit');
  expect(marked()).toEqual(['t3_old']);

  onChanged({ 'setting:allow:wykop': { newValue: ['^/$'] } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_old']);

  onChanged({ 'setting:allow:reddit': { newValue: ['^/$'] } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual([]);
  expect(badge()).toBe(0);
});

it('should use the stored post selector, the selector of the matching allowed path over it, and the default for an invalid one', async () => {
  history.replaceState(null, '', '/r/popular/');
  store = {
    'setting:selector:reddit': 'div.post',
    'setting:allow:reddit': ['^/$', { path: '^/r/popular/', selector: 'p.post' }],
    ...buckets('reddit', { t3_a: NOW - DAY, t3_b: NOW - DAY }),
  };
  document.body.innerHTML =
    '<div class="post"><shreddit-post id="t3_a"></shreddit-post></div><p class="post"><shreddit-post id="t3_b"></shreddit-post></p>';
  const isMarked = (tag: string) => document.querySelector(tag)?.classList.contains('purefeed-seen');
  await start('reddit');
  expect([isMarked('div'), isMarked('p')]).toEqual([false, true]);

  history.pushState(null, '', '/');
  append('t3_c');
  await vi.advanceTimersByTimeAsync(200);
  expect([isMarked('div'), isMarked('p')]).toEqual([true, false]);

  onChanged({ 'setting:selector:reddit': { newValue: 'div[' } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect([isMarked('div'), isMarked('p')]).toEqual([false, false]);
  expect(document.querySelectorAll('shreddit-post.purefeed-seen')).toHaveLength(2);
  expect(badge()).toBe(2);
});
