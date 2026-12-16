import type { SiteName } from './hosts.ts';

export const DEBUG_KEY = 'setting:debug';

export const enabledKey = (site: SiteName): string => `setting:enabled:${site}`;

export const isEnabled = (value: unknown): boolean => value !== false;
