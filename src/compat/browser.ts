export type Local = Pick<typeof chrome.storage.local, 'get' | 'set' | 'remove'>;
type Changed = Pick<typeof chrome.storage.onChanged, 'addListener'>;
type Received = Pick<typeof chrome.runtime.onMessage, 'addListener'>;
type Installed = Pick<typeof chrome.runtime.onInstalled, 'addListener'>;
type Started = Pick<typeof chrome.runtime.onStartup, 'addListener'>;

const host = globalThis as typeof globalThis & { browser?: typeof chrome; chrome?: typeof chrome };

const api = (): typeof chrome => host.browser ?? host.chrome;

export const storage = (): Local => api().storage.local;

export const storageChanged = (): Changed => api().storage.onChanged;

export const sendMessage = (message: unknown): Promise<unknown> => api().runtime.sendMessage(message);

export const messageReceived = (): Received => api().runtime.onMessage;

export const extensionInstalled = (): Installed => api().runtime.onInstalled;

export const browserStarted = (): Started => api().runtime.onStartup;

export const hasOrigins = (origins: readonly string[]): Promise<boolean> =>
  new Promise((resolve) => resolve(api().permissions.contains({ origins: [...origins] })));

export const requestOrigins = (origins: readonly string[]): Promise<boolean> =>
  new Promise((resolve) => resolve(api().permissions.request({ origins: [...origins] })));

export const setBadgeText = (details: chrome.action.BadgeTextDetails): Promise<void> => api().action.setBadgeText(details);
