import { describe, expect, it } from 'vitest';
import { distanceForScore, overlapFraction } from '../src/ui/lens.js';

describe('lens geometry', () => {
  it('overlap fraction runs from 0 (touching) to 1 (coincident)', () => {
    expect(overlapFraction(2)).toBe(0);
    expect(overlapFraction(0)).toBe(1);
    expect(overlapFraction(1)).toBeGreaterThan(0.3);
    expect(overlapFraction(1)).toBeLessThan(0.45);
  });
  it('is monotonic', () => {
    let prev = 2;
    for (let d = 0; d <= 2; d += 0.1) {
      const f = overlapFraction(d);
      expect(f).toBeLessThanOrEqual(prev);
      prev = f;
    }
  });
  it('inverts: the drawn overlap equals the score', () => {
    for (const s of [0, 0.1, 0.25, 0.5, 0.78, 0.9, 1]) {
      expect(overlapFraction(distanceForScore(s))).toBeCloseTo(s, 4);
    }
  });
  it('clamps out-of-range scores', () => {
    expect(distanceForScore(-1)).toBeCloseTo(2, 3);
    expect(distanceForScore(5)).toBeCloseTo(0, 3);
  });
});
