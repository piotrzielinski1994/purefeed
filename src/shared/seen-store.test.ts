import { expect, it } from 'vitest';
import { bucketKey, seenPrefix } from './seen-store.ts';

it('should return the per-platform prefix that every key of that platform starts with', () => {
  expect(seenPrefix('reddit')).toBe('seen:reddit:');
  expect(bucketKey('x', '2026-12-16').startsWith(seenPrefix('x'))).toBe(true);
  expect(bucketKey('x', '2026-12-16').startsWith(seenPrefix('reddit'))).toBe(false);
  expect(bucketKey('x', '2026-12-16').startsWith(seenPrefix('wykop'))).toBe(false);
});
