// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const section = (title: string) => README.split(/^## /m).find((s) => s.startsWith(`${title}\n`)) ?? '';

it('describes the platform toggles, seen counts, Clear history and the badge in Usage and the enabled keys in Privacy', () => {
  const usage = section('Usage');

  expect(usage).toMatch(/Hide seen posts on|platform toggle|per platform|per site/i);
  expect(usage).toMatch(/seen count|number of seen/i);
  expect(usage).toContain('Clear history');
  expect(usage).toMatch(/badge/i);
  expect(section('Privacy')).toContain('setting:enabled:');
  expect(section('Privacy')).toContain('setting:allow:');
  expect(section('Privacy')).toContain('setting:selector:');
  expect(usage).toContain('Allowed paths');
});

it('should name the day bucket key and the background deletion in Privacy and not the per-post key or the page-load deletion', () => {
  const privacy = section('Privacy');

  expect(privacy).toContain('seen:<platform>:<YYYY-MM-DD>');
  expect(privacy).toMatch(/30 days/);
  expect(privacy).toMatch(/background/i);
  expect(privacy).not.toContain('seen:<platform>:<id>');
  expect(privacy).not.toContain('when a supported page loads');
});

it('should send the user to the popup Grant access in Firefox step 3 and describe Grant access in Usage', () => {
  const step3 = section('Install in Firefox')
    .split('\n')
    .find((line) => line.startsWith('3. '));

  expect(step3).toContain('Grant access');
  expect(step3).toMatch(/reload/i);
  expect(step3).not.toContain('about:addons');
  expect(section('Usage')).toContain('Grant access');
});
