import { start } from './runtime.ts';
import { siteFor } from './sites.ts';

const site = siteFor(location.hostname);
if (site) void start(site);
