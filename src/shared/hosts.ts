export const PLATFORM_HOSTS = ['www.reddit.com', 'wykop.pl', 'x.com'] as const;

export const PLATFORM_MATCHES: readonly string[] = PLATFORM_HOSTS.map((host) => `https://${host}/*`);
