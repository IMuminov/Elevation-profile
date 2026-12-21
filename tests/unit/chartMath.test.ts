import { describe, expect, it } from 'vitest';
import { clampWindow, decayVelocity, elevationAt, panWindow, gainOverNext, paddedRange, smoothSlice, visibleRange } from '../../src/chart/chartMath';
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
  it('panWindow: profile follows the finger, keeps the width, stops at the route ends', () => {
    // 10 km window over a 1000 px plot = 10 m/px; swipe left 100 px → 1 km further along
    expect(panWindow(20_000, 30_000, -100, 1000, 100_000)).toEqual([21_000, 31_000]);
    expect(panWindow(20_000, 30_000, 100, 1000, 100_000)).toEqual([19_000, 29_000]);
    expect(panWindow(500, 10_500, 1000, 1000, 100_000)).toEqual([0, 10_000]);
    expect(panWindow(85_000, 95_000, -2000, 1000, 100_000)).toEqual([90_000, 100_000]);
    expect(panWindow(0, 100_000, -300, 1000, 100_000)).toEqual([0, 100_000]);
  });

  it('decayVelocity decays exponentially and never grows', () => {
    expect(decayVelocity(2, 0, 325)).toBe(2);
    expect(decayVelocity(2, 325, 325)).toBeCloseTo(2 / Math.E, 6);
    expect(decayVelocity(-1, 100, 325)).toBeGreaterThan(-1);
    expect(decayVelocity(1, -5, 325)).toBe(1);
  });
});

describe('interpolateY', () => {
  it('interpolates on the line, not at the next vertex', async () => {
    const { interpolateY } = await import('../../src/chart/chartMath');
    expect(interpolateY([0, 10, 20], [100, 200, 0], 5)).toBe(150);
    expect(interpolateY([0, 10, 20], [100, 200, 0], 15)).toBe(100);
    expect(interpolateY([0, 10], [100, 200], -1)).toBe(100);
    expect(interpolateY([0, 10], [100, 200], 99)).toBe(200);
    expect(interpolateY([], [], 1)).toBeNaN();
  });
});

describe('paddedRange minimum span', () => {
  it('expands a flat slice to the minimum span, centred', () => {
    const [lo, hi] = paddedRange(620, 660, 100);
    expect(hi - lo).toBe(100);
    expect((lo + hi) / 2).toBe(640);
  });
  it('keeps normal padding when the span exceeds the minimum', () => {
    const [lo, hi] = paddedRange(0, 200, 100);
    expect(lo).toBeCloseTo(-10);
    expect(hi).toBeCloseTo(220);
  });
});

describe('smoothSlice', () => {
  it('keeps end points and rounds a sharp peak slightly', () => {
    const xs = [0, 1, 2];
    const ys = [0, 10, 0];
    const gs = [1, 1, -1];
    const s = smoothSlice(xs, ys, gs, 0, 2);
    expect(s.x[0]).toBe(0);
    expect(s.x.at(-1)).toBe(2);
    expect(Math.max(...s.y)).toBeLessThan(10);
    expect(Math.max(...s.y)).toBeGreaterThan(6);
    expect(s.x.every((v, i) => i === 0 || v >= s.x[i - 1]!)).toBe(true);
  });
});

import { compactRange, distanceSplits, threeSplits } from '../../src/chart/chartMath';

describe('three-label dashboard axis', () => {
  const cases: Array<[string, number, number, number]> = [
    ['flat route', 300, 300.4, 40],
    ['below sea level', -240, -60, 40],
    ['high mountains (ft)', 4800, 11300, 40],
    ['metres', 90, 640, 12],
  ];
  for (const [name, a, b, minSpan] of cases) {
    it(`${name}: bounds contain the data, midpoint is exact and labels are distinct`, () => {
      const [lo, hi] = compactRange(a, b, minSpan);
      expect(lo).toBeLessThanOrEqual(a);
      expect(hi).toBeGreaterThanOrEqual(b);
      const [s0, s1, s2] = threeSplits(lo, hi);
      expect(s1).toBe((lo + hi) / 2);
      expect(Number.isInteger(s0) && Number.isInteger(s1) && Number.isInteger(s2)).toBe(true);
      expect(new Set([s0, s1, s2]).size).toBe(3);
    });
  }
  it('drops the middle distance label when it would not fit', () => {
    expect(distanceSplits(0, 100, 400, 50)).toEqual([0, 50, 100]);
    expect(distanceSplits(0, 100, 150, 50)).toEqual([0, 100]);
    expect(distanceSplits(5, 5, 400, 50)).toEqual([5]);
  });
});

import { captionGap, clampedTagLeft, endSplit, liveTagRight } from '../../src/chart/chartMath';

describe('dashboard axes: one label each, running tags', () => {
  it('labels only the top elevation and the end distance', () => {
    expect(endSplit(1200, 4800)).toEqual([4800]);
    expect(endSplit(0, 312.5)).toEqual([312.5]);
  });
  it('moves the live elevation tag half as far again to the right', () => {
    // plot starts at 70 px, the tag is 60 px wide and used to end 2 px before the plot: centre 38 → 57
    const right = liveTagRight(70, 60, 2, 1.5);
    expect(right - 30).toBeCloseTo(57);
    expect(liveTagRight(70, 60, 2, 1)).toBeCloseTo(68);
  });
  it('keeps the running distance tag inside the chart', () => {
    expect(clampedTagLeft(100, 40, 0, 300)).toBe(80);
    expect(clampedTagLeft(5, 40, 0, 300)).toBe(0);
    expect(clampedTagLeft(295, 40, 0, 300)).toBe(260);
  });
  it('finds the free room on the distance row around the running tag', () => {
    expect(captionGap(50, 300, null, 8)).toEqual([50, 292]);
    // tag near the start: the room after it
    expect(captionGap(50, 300, [60, 100], 8)).toEqual([108, 292]);
    // tag near the end: the room before it
    expect(captionGap(50, 300, [250, 290], 8)).toEqual([50, 242]);
    // no room at all
    const [l, r] = captionGap(50, 60, [40, 70], 8);
    expect(r - l).toBe(0);
  });
});
