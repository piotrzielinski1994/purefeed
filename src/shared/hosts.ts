export const PLATFORM_HOSTS = { 'www.reddit.com': 'reddit', 'wykop.pl': 'wykop', 'x.com': 'x' } as const;

export type SiteName = (typeof PLATFORM_HOSTS)[keyof typeof PLATFORM_HOSTS];

export const PLATFORMS: readonly SiteName[] = Object.values(PLATFORM_HOSTS);

export const PLATFORM_LABELS: Record<SiteName, string> = { reddit: 'Reddit', wykop: 'Wykop', x: 'X' };

export const PLATFORM_MATCHES: readonly string[] = Object.keys(PLATFORM_HOSTS).map((host) => `https://${host}/*`);
