// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const sources = (dir: string) =>
  readdirSync(join(SRC, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts'))
    .map((f) => join(SRC, dir, f))
    .filter((f) => f !== SELF);

it('should keep seen-store in src/shared and not in src/content', () => {
  expect(existsSync(join(SRC, 'shared', 'seen-store.ts'))).toBe(true);
  expect(existsSync(join(SRC, 'content', 'seen-store.ts'))).toBe(false);
});

it('should import nothing from src/content in src/popup, src/background or src/shared', () => {
  const offenders = ['popup', 'background', 'shared']
    .flatMap(sources)
    .filter((f) => /from\s+['"][^'"]*\/content\//.test(readFileSync(f, 'utf8')));

  expect(offenders).toEqual([]);
});

it('should build the platform prefix only through seenPrefix in runtime and popup', () => {
  const handBuilt = sources('.').filter((f) => /seenKey\([^,()]+,\s*(''|""|``)\s*\)/.test(readFileSync(f, 'utf8')));

  expect(handBuilt).toEqual([]);
  expect(readFileSync(join(SRC, 'content', 'runtime.ts'), 'utf8')).toContain('seenPrefix(');
  expect(readFileSync(join(SRC, 'popup', 'popup.ts'), 'utf8')).toContain('seenPrefix(');
});
