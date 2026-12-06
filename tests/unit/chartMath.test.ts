import { describe, expect, it } from 'vitest';
import { clampWindow, elevationAt, gainOverNext, paddedRange, visibleRange } from '../../src/chart/chartMath';
import type { ProfilePoint } from '../../src/types';

const pts: ProfilePoint[] = Array.from({ length: 11 }, (_, i) => ({
  d: i * 1000,
  lng: 0,
  lat: 0,
  eRaw: i * 10,
  e: i * 10,
  grade: 1,
}));

describe('chartMath', () => {
  it('visibleRange includes neighbours and clamps', () => {
    const xs = Float64Array.from({ length: 11 }, (_, i) => i);
    expect(visibleRange(xs, 3.5, 6.5)).toEqual([3, 7]);
    expect(visibleRange(xs, -5, 100)).toEqual([0, 10]);
    expect(visibleRange(xs, 4, 4)).toEqual([3, 4]);
    expect(visibleRange(new Float64Array(0), 0, 1)).toEqual([0, -1]);
  });
  it('elevationAt interpolates and clamps', () => {
    expect(elevationAt(pts, 2500)).toBeCloseTo(25);
    expect(elevationAt(pts, -10)).toBe(0);
    expect(elevationAt(pts, 99999)).toBe(100);
    expect(elevationAt([], 5)).toBeNaN();
  });
  it('gainOverNext', () => {
    expect(gainOverNext(pts, 2000, 1609)).toBeCloseTo(16.09);
    expect(gainOverNext(pts, 9500, 5000)).toBeCloseTo(5);
    expect(gainOverNext([], 0, 1)).toBe(0);
  });
  it('clampWindow keeps width when possible', () => {
    expect(clampWindow(-500, 500, 10000)).toEqual([0, 1000]);
    expect(clampWindow(9500, 10500, 10000)).toEqual([9000, 10000]);
    expect(clampWindow(0, 50000, 10000)).toEqual([0, 10000]);
  });
  it('paddedRange adds headroom', () => {
    const [lo, hi] = paddedRange(100, 200);
    expect(lo).toBeCloseTo(95);
    expect(hi).toBeCloseTo(210);
    expect(paddedRange(5, 5)[1]).toBeGreaterThan(5);
  });
});
