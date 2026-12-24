import { describe, expect, it } from 'vitest';
import { poolShare } from '../bayLamps';

describe('street lamps', () => {
  it('together light the road no more than one does', () => {
    expect(poolShare([], 15)).toBeCloseTo(1);
    // a lamp across the street hardly counts
    expect(poolShare([14], 15)).toBeGreaterThan(0.95);
    for (const n of [1, 2, 3, 5]) {
      const each = poolShare(Array(n).fill(0), 15);
      // (each one's pool multiplies what's there by up to 1 + 30 of these)
      expect((1 + 30 * each) ** (n + 1)).toBeCloseTo(31, 4);
    }
    expect(poolShare([4, 6], 15)).toBeLessThan(poolShare([8], 15));
  });
});
