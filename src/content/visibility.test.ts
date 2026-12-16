import { describe, expect, it } from 'vitest';
import { isVisibleEnough } from './visibility.ts';

describe('isVisibleEnough', () => {
  it.each([
    [0.5, 100, 1000, true],
    [0.49, 100, 1000, false],
    [0.2, 500, 1000, true],
    [0.2, 499, 1000, false],
  ])('ratio %s, visible %spx of %spx viewport -> %s', (ratio, height, viewport, expected) => {
    expect(isVisibleEnough(ratio, height, viewport)).toBe(expected);
  });
});
