import { describe, expect, it } from 'vitest';
import { RETENTION_MS, seenKey, splitSeen } from './seen-store.ts';

describe('splitSeen', () => {
  it('keeps fresh seen keys, expires old or malformed ones, ignores other keys', () => {
    const now = 10 * RETENTION_MS;
    const fresh = seenKey('x', '1');
    const old = seenKey('x', '2');
    const bad = seenKey('x', '3');
    const { seen, expired } = splitSeen({ [fresh]: now - 1, [old]: now - RETENTION_MS, [bad]: 'nope', other: 1 }, now);
    expect([...seen]).toEqual([fresh]);
    expect(expired).toEqual([old, bad]);
  });
});
