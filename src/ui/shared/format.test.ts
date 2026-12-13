import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../shared/settings.ts';

const loadFormat = () => import('./format.ts');

describe('popup threshold and retention labels (AC-062)', () => {
  it('should label mode exact only with the current exact threshold (TC-082)', async () => {
    const { thresholdLabel } = await loadFormat();
    expect(thresholdLabel({ ...DEFAULT_SETTINGS, mode: 'exact' })).toBe('Exact >= 95%');
    expect(thresholdLabel({ ...DEFAULT_SETTINGS, mode: 'exact', exactThreshold: 97 })).toBe('Exact >= 97%');
    expect(thresholdLabel({ ...DEFAULT_SETTINGS, nearThreshold: 85 })).toBe('Similar >= 85%');
  });
});
