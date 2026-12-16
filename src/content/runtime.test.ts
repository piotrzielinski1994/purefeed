import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { start } from './runtime.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 16);
const VIEWPORT = 1000;

let store: Record<string, unknown>;
let onIntersect: (entries: unknown[]) => void;
let onChanged: (changes: Record<string, { newValue?: unknown }>, area: string) => void;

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
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async () => ({ ...store }),
        set: async (items: Record<string, unknown>) => Object.assign(store, items),
        remove: async (keys: string[]) => {
          for (const k of keys) delete store[k];
        },
      },
      onChanged: {
        addListener: (cb: typeof onChanged) => {
          onChanged = cb;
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
