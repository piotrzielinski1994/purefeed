import { expect, it } from 'vitest';
import { seenKey, seenPrefix } from './seen-store.ts';

it('should return the per-platform prefix that every key of that platform starts with', () => {
  expect(seenPrefix('reddit')).toBe('seen:reddit:');
  expect(seenKey('x', '9').startsWith(seenPrefix('x'))).toBe(true);
  expect(seenKey('x', '9').startsWith(seenPrefix('reddit'))).toBe(false);
  expect(seenKey('x', '9').startsWith(seenPrefix('wykop'))).toBe(false);
});
