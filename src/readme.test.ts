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
});
