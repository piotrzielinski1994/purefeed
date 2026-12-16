import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { start } from './runtime.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 16);
const VIEWPORT = 1000;

const RealMutationObserver = globalThis.MutationObserver;
let observers: MutationObserver[];
let store: Record<string, unknown>;
let onIntersect: (entries: unknown[]) => void;
let listeners: Array<(changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string) => void>;
let sent: ReturnType<typeof vi.fn>;
const onChanged = (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string) => {
  for (const cb of listeners) cb(changes, area);
};
const badge = () => (sent.mock.calls.at(-1)?.[0] as { count?: number } | undefined)?.count;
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

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  store = {};
  listeners = [];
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
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: sent },
    storage: {
      local: {
        get: async () => ({ ...store }),
        set: async (items: Record<string, unknown>) => Object.assign(store, items),
        remove: async (keys: string[]) => {
          for (const k of keys) delete store[k];
        },
      },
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

  expect(store).toEqual({ 'seen:reddit:t3_half': NOW + 1000, 'seen:reddit:t3_tall': NOW + 1000 });
});

it('outlines only posts seen on an earlier page load, also posts added later', async () => {
  store = { 'seen:reddit:t3_old': NOW - DAY, 'seen:reddit:t3_late': NOW - DAY };
  feed('t3_old', 't3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  vi.advanceTimersByTime(1000);
  document.body.insertAdjacentHTML('beforeend', '<article><shreddit-post id="t3_late"></shreddit-post></article>');
  await vi.advanceTimersByTimeAsync(200);

  expect([...document.querySelectorAll('.purefeed-seen')].map((el) => el.querySelector('shreddit-post')?.id)).toEqual(['t3_old', 't3_late']);
  expect(store['seen:reddit:t3_new']).toBe(NOW + 1000);
});

it('deletes entries older than 30 days and does not outline their posts', async () => {
  store = { 'seen:reddit:t3_expired': NOW - 30 * DAY, 'seen:reddit:t3_fresh': NOW - 29 * DAY };
  feed('t3_expired', 't3_fresh');
  await start('reddit');

  expect(Object.keys(store)).toEqual(['seen:reddit:t3_fresh']);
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
  store = { 'setting:enabled:reddit': false, 'seen:reddit:t3_old': NOW - DAY };
  feed('t3_old', 't3_new');
  await start('reddit');

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);

  expect(marked()).toEqual([]);
  expect(store).not.toHaveProperty('seen:reddit:t3_new');
  expect(badge()).toBe(0);
});

it('unmarks every post and clears the count within 1 s if the platform is turned off in an open tab', async () => {
  store = { 'setting:debug': true, 'seen:reddit:t3_old': NOW - DAY };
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

  expect(store).not.toHaveProperty('seen:reddit:t3_new');
});

it('marks posts seen on an earlier page load and records again if the platform is turned on in an open tab', async () => {
  store = { 'setting:enabled:reddit': false, 'seen:reddit:t3_old': NOW - DAY };
  feed('t3_old', 't3_new');
  await start('reddit');
  expect(marked()).toEqual([]);

  onChanged({ 'setting:enabled:reddit': { oldValue: false, newValue: true } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_old']);
  expect(badge()).toBe(1);

  show(post('t3_new'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(store['seen:reddit:t3_new']).toBe(NOW + 2000);
  expect(marked()).toEqual(['t3_old']);
});

it('keeps marks, count and recording if another platform is turned off or the setting changes outside storage.local', async () => {
  store = { 'seen:reddit:t3_a': NOW - DAY, 'seen:reddit:t3_b': NOW - DAY };
  feed('t3_a', 't3_b', 't3_c');
  await start('reddit');

  onChanged({ 'setting:enabled:x': { newValue: false } }, 'local');
  onChanged({ 'setting:enabled:reddit': { newValue: false } }, 'sync');
  onChanged({ 'seen:x:9': { oldValue: NOW - DAY } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual(['t3_a', 't3_b']);
  expect(badge()).toBe(2);

  show(post('t3_c'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(store['seen:reddit:t3_c']).toBe(NOW + 2000);
});

it('unmarks a post within 1 s and records it again if its seen record is removed from storage', async () => {
  store = { 'seen:reddit:t3_old': NOW - DAY };
  feed('t3_old');
  await start('reddit');
  expect(badge()).toBe(1);

  delete store['seen:reddit:t3_old'];
  onChanged({ 'seen:reddit:t3_old': { oldValue: NOW - DAY } }, 'local');
  await vi.advanceTimersByTimeAsync(1000);
  expect(marked()).toEqual([]);
  expect(badge()).toBe(0);

  show(post('t3_old'), 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(store['seen:reddit:t3_old']).toBe(NOW + 2000);
});

it.each([false, true])('reports the number of marked posts if debug mode is %s', async (debug) => {
  store = { 'setting:debug': debug, 'seen:reddit:t3_a': NOW - DAY, 'seen:reddit:t3_b': NOW - DAY };
  feed('t3_a', 't3_b', 't3_c');
  await start('reddit');

  expect(badge()).toBe(2);
});

it('counts distinct marked post IDs of the page load, also posts removed from the DOM later', async () => {
  store = { 'seen:reddit:t3_a': NOW - DAY, 'seen:reddit:t3_b': NOW - DAY };
  feed('t3_a');
  await start('reddit');

  post('t3_a').remove();
  append('t3_b', 't3_b');
  await vi.advanceTimersByTimeAsync(200);

  expect(badge()).toBe(2);
});

it('reports the new count within 1 s if a post added by infinite scroll gets marked', async () => {
  store = { 'seen:reddit:t3_late': NOW - DAY };
  feed('t3_new');
  await start('reddit');

  append('t3_late');
  await vi.advanceTimersByTimeAsync(999);

  expect(badge()).toBe(1);
});
