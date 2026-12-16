// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type BuildResult, build } from '../../scripts/build.ts';

type Manifest = {
  permissions?: string[];
  host_permissions?: string[];
  background?: { service_worker?: string; scripts?: string[] };
  options_ui?: unknown;
  options_page?: unknown;
};

let out: string;
let result: BuildResult;

const manifest = (dir: string): Manifest => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), 'purefeed-manifest-'));
  result = await build({ outDir: out });
}, 60_000);

afterAll(() => {
  rmSync(out, { recursive: true, force: true });
});

it('builds a Chrome service worker and Firefox background scripts with storage as the only permission and no options page', () => {
  const chrome = manifest(result.chromeDir);
  const firefox = manifest(result.firefoxDir);

  expect(chrome.background?.scripts).toBeUndefined();
  expect(chrome.background?.service_worker).toEqual(expect.any(String));
  expect(existsSync(join(result.chromeDir, chrome.background?.service_worker ?? ''))).toBe(true);

  expect(firefox.background?.service_worker).toBeUndefined();
  expect(firefox.background?.scripts).toEqual([expect.any(String)]);
  expect((firefox.background?.scripts ?? []).every((script) => existsSync(join(result.firefoxDir, script)))).toBe(true);

  for (const m of [chrome, firefox]) {
    expect(m.permissions).toEqual(['storage']);
    expect(m).not.toHaveProperty('options_ui');
    expect(m).not.toHaveProperty('options_page');
  }
});

it('should keep storage as the only permission and the 3 origins as host permissions with no optional permissions in both manifests', () => {
  for (const m of [manifest(result.chromeDir), manifest(result.firefoxDir)]) {
    expect(m.permissions).toEqual(['storage']);
    expect(m.host_permissions).toEqual(['https://www.reddit.com/*', 'https://wykop.pl/*', 'https://x.com/*']);
    expect(m).not.toHaveProperty('optional_permissions');
    expect(m).not.toHaveProperty('optional_host_permissions');
  }
});
