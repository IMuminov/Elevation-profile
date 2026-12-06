import { describe, expect, it } from 'vitest';
import { bbox, bearing, cumulativeDistances, haversine, interpolate } from '../../src/util/geo';

describe('geo', () => {
  it('haversine', () => {
    expect(haversine([0, 0], [0, 0])).toBe(0);
    expect(haversine([0, 0], [0, 1])).toBeCloseTo(111195, -2);
    expect(haversine([-74.006, 40.7128], [-87.6298, 41.8781])).toBeGreaterThan(1_100_000);
    expect(haversine([-74.006, 40.7128], [-87.6298, 41.8781])).toBeLessThan(1_200_000);
  });
  it('bearing', () => {
    expect(bearing([0, 0], [0, 1])).toBeCloseTo(0);
    expect(bearing([0, 0], [1, 0])).toBeCloseTo(90);
    expect(bearing([0, 0], [0, -1])).toBeCloseTo(180);
    expect(bearing([0, 0], [-1, 0])).toBeCloseTo(270);
  });
  it('interpolate, cumulative distances and bbox', () => {
    expect(interpolate([0, 0], [10, 20], 0.5)).toEqual([5, 10]);
    const c = cumulativeDistances([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    expect(c[0]).toBe(0);
    expect(c[2]).toBeCloseTo(2 * 111195, -2);
    expect(
      bbox([
        [1, 5],
        [-3, 2],
        [4, 9],
      ]),
    ).toEqual([-3, 2, 4, 9]);
  });
});
