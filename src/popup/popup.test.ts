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
const shown = (el: Element) => !el.closest('[hidden]');
const checkboxes = () => [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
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
  await import('./popup.ts');
};
const loaded = () => vi.waitFor(() => expect(count('Reddit') ?? '').toMatch(/^\d/));
const seen = (site: string) => Object.keys(store).filter((k) => k.startsWith(`seen:${site}:`)).length;

beforeEach(() => {
  store = {};
  local = {
    get: vi.fn(async (keys?: Keys) => pick(keys)),
    set: vi.fn(async (items: Record<string, unknown>) => {
      Object.assign(store, items);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const k of [keys].flat()) delete store[k];
    }),
  };
  vi.stubGlobal('chrome', { storage: { local, onChanged: { addListener: () => undefined } } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

it('shows the stored debug setting and saves the checkbox state', async () => {
  store = { 'setting:debug': true };
  await open();
  await vi.waitFor(() => expect(debugBox()?.checked).toBe(true));

  debugBox()?.click();
  await vi.waitFor(() => expect(store['setting:debug']).toBe(false));
});

it('shows a checked platform checkbox for Reddit, Wykop and X in that order if storage is empty', async () => {
  await open();
  await loaded();

  expect(platformBoxes().map(nameOf)).toEqual(['Hide seen posts on Reddit', 'Hide seen posts on Wykop', 'Hide seen posts on X']);
  expect(platformBoxes().map((b) => b.checked)).toEqual([true, true, true]);
});

it('shows a platform unchecked if its setting is stored as false', async () => {
  store = { 'setting:enabled:x': false };
  await open();
  await loaded();

  expect([toggle('Reddit')?.checked, toggle('Wykop')?.checked, toggle('X')?.checked]).toEqual([true, true, false]);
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
    'seen:reddit:t3_a': now - DAY,
    'seen:reddit:t3_b': now - DAY,
    'seen:reddit:t3_old': now - 30 * DAY,
    'seen:wykop:link-1': now - DAY,
    'setting:debug': false,
  };
  await open();
  await loaded();

  expect(counts()).toEqual(['2', '1', '0']);
});

it('shows the seen count in en-US grouping also if the platform is turned off', async () => {
  const now = Date.now();
  store = Object.fromEntries(Array.from({ length: 1284 }, (_, i) => [`seen:reddit:t3_${i}`, now - DAY]));
  store['setting:enabled:reddit'] = false;
  await open();
  await loaded();

  expect(count('Reddit')).toBe('1,284');
  expect(toggle('Reddit')?.checked).toBe(false);
});

it('shows dashes and disabled controls until the storage read resolves', async () => {
  const pending: Array<() => void> = [];
  local.get.mockImplementation((keys?: Keys) => new Promise((resolve) => pending.push(() => resolve(pick(keys)))));
  store = { 'seen:reddit:t3_a': Date.now() - DAY };
  await open();

  expect(counts()).toEqual(['-', '-', '-']);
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
  store = { 'seen:reddit:a': Date.now() - DAY, 'seen:reddit:b': Date.now() - DAY, 'seen:wykop:link-1': Date.now() - DAY };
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
  store = { 'seen:reddit:a': Date.now() - DAY, 'seen:reddit:b': Date.now() - DAY, 'seen:wykop:link-1': Date.now() - DAY };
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
    'seen:reddit:a': Date.now() - DAY,
    'seen:wykop:link-1': Date.now() - DAY,
    'seen:x:9': Date.now() - 40 * DAY,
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
  store = { 'seen:reddit:a': Date.now() - DAY };
  await open();
  await loaded();
  await click('Clear history');
  await click('Delete');
  await vi.waitFor(() => expect(shownText()).toContain('History cleared.'));

  store['seen:reddit:t3_z'] = Date.now();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(store).toHaveProperty('seen:reddit:t3_z');

  await open();
  await loaded();
  expect(count('Reddit')).toBe('1');
});

it('shows an error, reads the counts again and enables Clear history if the removal fails', async () => {
  store = { 'seen:reddit:a': Date.now() - DAY, 'seen:reddit:b': Date.now() - DAY, 'seen:wykop:link-1': Date.now() - DAY };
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
