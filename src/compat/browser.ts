type Local = Pick<typeof chrome.storage.local, 'get' | 'set' | 'remove'>;
type Changed = Pick<typeof chrome.storage.onChanged, 'addListener'>;

const host = globalThis as typeof globalThis & { browser?: typeof chrome; chrome?: typeof chrome };

const api = (): typeof chrome => host.browser ?? host.chrome;

export const storage = (): Local => api().storage.local;

export const storageChanged = (): Changed => api().storage.onChanged;
