import { afterEach, beforeEach, expect, it, type Mock, vi } from 'vitest';
import { clearHistory, seenPost } from '../shared/messages.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 16, 12);

type Keys = null | undefined | string | string[] | Record<string, unknown>;
type Listener = (message: unknown, sender: object, sendResponse: (response?: unknown) => void) => unknown;

let store: Record<string, unknown>;
let local: {
  get: Mock<(keys?: Keys) => Promise<Record<string, unknown>>>;
  set: Mock<(items: Record<string, unknown>) => Promise<void>>;
  remove: Mock<(keys: string | string[]) => Promise<void>>;
};
let onMessage: Listener[];
let onInstalled: Array<(details: unknown) => void>;
let onStartup: Array<() => void>;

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
const deferred = () => {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};
const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const startBackground = async () => {
  vi.resetModules();
  onMessage = [];
  onInstalled = [];
  onStartup = [];
  await import('./main.ts');
};
const send = (message: unknown) =>
  new Promise<unknown>((resolve, reject) => {
    let waits = false;
    for (const listener of onMessage) {
      const result = listener(message, {}, resolve);
      if (result === true) waits = true;
      else if (result instanceof Promise) {
        waits = true;
        result.then(resolve, reject);
      }
    }
    if (!waits) resolve(undefined);
  });
const installed = () => {
  for (const cb of onInstalled) cb({ reason: 'update' });
};
const started = () => {
  for (const cb of onStartup) cb();
};
const wholeReads = () => local.get.mock.calls.filter(([keys]) => keys === null || keys === undefined).length;
const settles = async (expected: Record<string, unknown>) => {
  await vi.waitFor(() => expect(store).toEqual(expected));
  await tick(50);
  expect(store).toEqual(expected);
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  store = {};
  onMessage = [];
  onInstalled = [];
  onStartup = [];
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
      onMessage: {
        addListener: (cb: Listener) => {
          onMessage.push(cb);
        },
      },
      onInstalled: {
        addListener: (cb: (details: unknown) => void) => {
          onInstalled.push(cb);
        },
      },
      onStartup: {
        addListener: (cb: () => void) => {
          onStartup.push(cb);
        },
      },
    },
    storage: { local, onChanged: { addListener: () => undefined } },
    action: { setBadgeText: async () => undefined },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('should store each seen post in the day bucket of its UTC day and write no per-post key if seen messages arrive', async () => {
  vi.setSystemTime(Date.UTC(2026, 11, 17, 0, 0, 1));
  const lastMs = Date.UTC(2026, 11, 16, 23, 59, 59, 999);
  const midnight = Date.UTC(2026, 11, 17);
  await startBackground();

  await send(seenPost('reddit', 't3_a', lastMs));
  await send(seenPost('reddit', 't3_b', midnight));

  await settles({ 'seen:reddit:2026-12-16': { t3_a: lastMs }, 'seen:reddit:2026-12-17': { t3_b: midnight } });
});

it('should keep the other entries of the day bucket if a seen message for that day arrives', async () => {
  store = { 'seen:reddit:2026-12-16': { t3_a: NOW - 1000 }, 'setting:debug': true };
  await startBackground();

  await send(seenPost('reddit', 't3_b', NOW));

  await settles({ 'seen:reddit:2026-12-16': { t3_a: NOW - 1000, t3_b: NOW }, 'setting:debug': true });
});

it('should change no storage key if a seen message has an unknown site, an empty post ID or a time that is not a number', async () => {
  store = { 'seen:reddit:2026-12-16': { t3_a: NOW - 1000 }, 'setting:debug': true };
  const before = copy(store);
  await startBackground();

  await send({ ...seenPost('reddit', 't3_b', NOW), site: 'twitter' });
  await send({ ...seenPost('reddit', 't3_b', NOW), id: '' });
  await send({ ...seenPost('reddit', 't3_b', NOW), at: Number.NaN });
  await tick(50);
  expect(store).toEqual(before);

  await send(seenPost('reddit', 't3_c', NOW));
  await settles({ ...before, 'seen:reddit:2026-12-16': { t3_a: NOW - 1000, t3_c: NOW } });
});

it('should keep every post if 2 seen messages for the same platform and day arrive before the first write settles', async () => {
  local.set.mockImplementation(async (items: Record<string, unknown>) => {
    await tick(10);
    Object.assign(store, copy(items));
  });
  await startBackground();

  void send(seenPost('reddit', 't3_a', NOW));
  void send(seenPost('reddit', 't3_b', NOW + 1));

  await settles({ 'seen:reddit:2026-12-16': { t3_a: NOW, t3_b: NOW + 1 } });
});

it('should remove every seen key, day buckets and legacy keys, and no other key if a clear request arrives', async () => {
  store = {
    'seen:reddit:2026-12-16': { t3_a: NOW - 1000 },
    'seen:wykop:2026-12-10': { 'link-1': NOW - 6 * DAY },
    'seen:x:2026-10-01': { 9: NOW - 76 * DAY },
    'seen:reddit:t3_legacy': NOW - DAY,
    'setting:debug': true,
    'setting:enabled:x': false,
  };
  await startBackground();

  await send(clearHistory());

  expect(store).toEqual({ 'setting:debug': true, 'setting:enabled:x': false });
});

it('should not keep a post received before the clear request and keep a post received after the clear completed', async () => {
  const gate = deferred();
  local.set.mockImplementation(async (items: Record<string, unknown>) => {
    await gate.promise;
    Object.assign(store, copy(items));
  });
  store = { 'setting:debug': true };
  await startBackground();

  void send(seenPost('reddit', 't3_a', NOW));
  const cleared = send(clearHistory());
  await tick();
  gate.resolve();
  await cleared;
  await tick(50);
  expect(store).toEqual({ 'setting:debug': true });

  await send(seenPost('reddit', 't3_b', NOW + 1));
  await settles({ 'seen:reddit:2026-12-16': { t3_b: NOW + 1 }, 'setting:debug': true });
});

it('should read the whole storage once on install, on browser start, on a clear request and on the first seen post of a platform per day only', async () => {
  await startBackground();

  installed();
  await vi.waitFor(() => expect(wholeReads()).toBe(1));
  await tick();
  expect(wholeReads()).toBe(1);

  started();
  await vi.waitFor(() => expect(wholeReads()).toBe(2));
  await tick();
  expect(wholeReads()).toBe(2);

  await send(clearHistory());
  await tick();
  expect(wholeReads()).toBe(3);

  await send(seenPost('reddit', 't3_a', NOW));
  await vi.waitFor(() => expect(store).toHaveProperty(['seen:reddit:2026-12-16', 't3_a']));
  await vi.waitFor(() => expect(wholeReads()).toBe(4));
  await tick();
  expect(wholeReads()).toBe(4);

  await send(seenPost('reddit', 't3_b', NOW + 1));
  await vi.waitFor(() => expect(store).toHaveProperty(['seen:reddit:2026-12-16', 't3_b']));
  await tick();
  expect(wholeReads()).toBe(4);
});

it('should remove day buckets before the day of 30 days ago and keep the bucket of that day if the browser starts', async () => {
  store = {
    'seen:reddit:2026-11-15': { t3_a: Date.UTC(2026, 10, 15, 13) },
    'seen:reddit:2026-11-16': { t3_b: Date.UTC(2026, 10, 16, 13) },
    'setting:debug': false,
  };
  await startBackground();

  started();

  await settles({ 'seen:reddit:2026-11-16': { t3_b: Date.UTC(2026, 10, 16, 13) }, 'setting:debug': false });
});

const LEGACY = {
  'seen:reddit:t3_a': Date.UTC(2026, 11, 10, 8),
  'seen:x:9': NOW - 31 * DAY,
  'seen:wykop:link-1': 'bad',
  'seen:twitter:1': NOW - DAY,
  'seen:reddit:2026-12-10': { t3_b: Date.UTC(2026, 11, 10, 9) },
  'setting:debug': true,
};
const MIGRATED = {
  'seen:reddit:2026-12-10': { t3_a: Date.UTC(2026, 11, 10, 8), t3_b: Date.UTC(2026, 11, 10, 9) },
  'setting:debug': true,
};

it('should move fresh legacy seen records into their day buckets and remove every legacy key if the extension is installed or updated', async () => {
  store = copy(LEGACY);
  await startBackground();

  installed();

  await settles(MIGRATED);
});

it('should keep the later time if a legacy record and its day bucket hold the same post ID', async () => {
  const t1 = Date.UTC(2026, 11, 10, 8);
  const t2 = Date.UTC(2026, 11, 10, 9);
  store = { 'seen:reddit:t3_a': t2, 'seen:reddit:2026-12-10': { t3_a: t1 } };
  await startBackground();

  installed();

  await settles({ 'seen:reddit:2026-12-10': { t3_a: t2 } });
});

it('should change nothing on a second sweep and complete a cut-off migration with the same result', async () => {
  store = copy(LEGACY);
  await startBackground();
  installed();
  await settles(MIGRATED);

  started();
  await vi.waitFor(() => expect(wholeReads()).toBe(2));
  await settles(MIGRATED);

  store = {
    'seen:reddit:t3_a': Date.UTC(2026, 11, 10, 8),
    'seen:x:9': NOW - 31 * DAY,
    'seen:reddit:2026-12-10': { t3_a: Date.UTC(2026, 11, 10, 8), t3_b: Date.UTC(2026, 11, 10, 9) },
    'setting:debug': true,
  };
  started();

  await settles(MIGRATED);
});
