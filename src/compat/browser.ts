type Local = Pick<typeof chrome.storage.local, 'get' | 'set' | 'remove'>;

const host = globalThis as typeof globalThis & { browser?: typeof chrome; chrome?: typeof chrome };

export const storage = (): Local => (host.browser ?? host.chrome).storage.local;
