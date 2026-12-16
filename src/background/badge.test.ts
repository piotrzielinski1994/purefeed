import { beforeEach, expect, it, vi } from 'vitest';
import { markedCount } from '../shared/messages.ts';

type Sender = { tab?: { id?: number } };
type Listener = (message: unknown, sender: Sender, sendResponse: (response?: unknown) => void) => unknown;

const BADGE = /^(|[1-9][0-9]{0,2}|999\+)$/;

let listeners: Listener[];
let badges: Map<number | 'global', string>;
let colors: ReturnType<typeof vi.fn>;
const startBackground = async () => {
  vi.resetModules();
  listeners = [];
  await import('./main.ts');
};
const report = (tabId: number | undefined, message: unknown) => {
  for (const listener of listeners) listener(message, tabId === undefined ? {} : { tab: { id: tabId } }, () => undefined);
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  badges = new Map();
  colors = vi.fn(async () => undefined);
  vi.stubGlobal('chrome', {
    runtime: {
      onMessage: {
        addListener: (cb: Listener) => {
          listeners.push(cb);
        },
      },
      onInstalled: { addListener: () => undefined },
      onStartup: { addListener: () => undefined },
    },
    storage: {
      local: { get: async () => ({}), set: async () => undefined, remove: async () => undefined },
      onChanged: { addListener: () => undefined },
    },
    action: {
      setBadgeText: async ({ tabId, text }: { tabId?: number; text: string }) => {
        badges.set(tabId ?? 'global', text);
      },
      setBadgeBackgroundColor: colors,
      setBadgeTextColor: colors,
    },
  });
  return () => vi.unstubAllGlobals();
});

it.each([
  [0, ''],
  [1, '1'],
  [999, '999'],
  [1000, '999+'],
])('sets the badge text of the tab for count %i to "%s"', async (count, text) => {
  await startBackground();

  report(7, markedCount(count));

  await vi.waitFor(() => expect(badges.get(7)).toBe(text));
});

it('sets the badge of each tab to its own count', async () => {
  await startBackground();

  report(1, markedCount(3));
  report(2, markedCount(1));

  await vi.waitFor(() => expect(Object.fromEntries(badges)).toEqual({ 1: '3', 2: '1' }));
});

it('ignores a message that comes from no tab or is not a marked-post count', async () => {
  await startBackground();

  report(undefined, markedCount(4));
  report(1, { count: 4 });
  report(1, 'hello');
  await tick();
  expect(badges.size).toBe(0);

  report(1, markedCount(4));
  await vi.waitFor(() => expect(Object.fromEntries(badges)).toEqual({ 1: '4' }));
});

it('updates the badge from the next count if the background was stopped and started again', async () => {
  await startBackground();
  report(1, markedCount(3));
  await vi.waitFor(() => expect(badges.get(1)).toBe('3'));

  await startBackground();
  report(1, markedCount(4));

  await vi.waitFor(() => expect(badges.get(1)).toBe('4'));
});

it('keeps the browser default badge colors and sets no text other than the count', async () => {
  await startBackground();

  for (const [tab, count] of [
    [1, 0],
    [2, 5],
    [3, 42],
    [4, 999],
    [5, 1000],
    [6, 123456],
  ]) {
    report(tab, markedCount(count));
  }

  await vi.waitFor(() => expect(badges.size).toBe(6));
  expect([...badges.values()].filter((text) => !BADGE.test(text))).toEqual([]);
  expect(colors).not.toHaveBeenCalled();
});
