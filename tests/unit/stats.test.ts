import { describe, expect, it } from 'vitest';
import type { ProfilePoint } from '../../src/types';
import { ascentDescent, computeStats, findClimbs, findDescents, windowStats } from '../../src/profile/stats';
import { computeGrades } from '../../src/profile/grades';

function lcg(seed: number) {
  let s = seed;
  return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
}

const toPoints = (d: Float64Array, e: ArrayLike<number>): ProfilePoint[] => {
  const g = computeGrades(d, Float32Array.from(e as ArrayLike<number>));
  return Array.from(d, (dd, i) => ({
    d: dd,
    lng: -100 + i * 1e-4,
    lat: 40,
    eRaw: e[i]!,
    e: e[i]!,
    grade: g[i]!,
  }));
};

describe('ascentDescent', () => {
  it('noisy flat line has ~no ascent', () => {
    const r = lcg(42);
    const e = Float32Array.from({ length: 2000 }, () => 100 + (r() * 2 - 1));
    const { ascent, descent } = ascentDescent(e);
    expect(ascent).toBeLessThan(5);
    expect(descent).toBeLessThan(5);
  });
  it('a 0→500 m ramp has ascent exactly 500', () => {
    const e = Float32Array.from({ length: 101 }, (_, i) => i * 5);
    expect(ascentDescent(e)).toEqual({ ascent: 500, descent: 0 });
  });
  it('counts up-and-down correctly', () => {
    const e = [0, 10, 0, 10, 0];
    expect(ascentDescent(e)).toEqual({ ascent: 20, descent: 20 });
    expect(ascentDescent([])).toEqual({ ascent: 0, descent: 0 });
  });
});

describe('climbs and descents', () => {
  const n = 241;
  const d = Float64Array.from({ length: n }, (_, i) => i * 100);
  // up 600 m over 12 km then down 600 m over 12 km
  const e = Float32Array.from(d, (_, i) => (i <= 120 ? i * 5 : 600 - (i - 120) * 5));
  const g = computeGrades(d, e);
  it('finds one climb and one descent on a mountain', () => {
    const c = findClimbs(d, e, {}, g);
    const ds = findDescents(d, e, {}, g);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ startD: 0, endD: 12000, gain: 600 });
    expect(c[0]!.avgGrade).toBeCloseTo(5, 2);
    expect(ds).toHaveLength(1);
    expect(ds[0]).toMatchObject({ startD: 12000, endD: 24000, gain: -600 });
    expect(ds[0]!.avgGrade).toBeCloseTo(-5, 2);
    expect(ds[0]!.maxGrade).toBeLessThan(0);
  });
  it('allows small dips inside a climb but splits on big ones', () => {
    const d2 = Float64Array.from({ length: 11 }, (_, i) => i * 1000);
    const small = [0, 40, 80, 72, 120, 160, 200, 0, 0, 0, 0];
    expect(findClimbs(d2, small, { minGain: 60 })).toHaveLength(1);
    const big = [0, 80, 160, 100, 120, 200, 260, 270, 270, 270, 270];
    expect(findClimbs(d2, big, { minGain: 60, maxDip: 10 }).length).toBe(2);
  });
  it('rejects climbs that are too small or too gentle', () => {
    const d2 = Float64Array.from({ length: 5 }, (_, i) => i * 1000);
    expect(findClimbs(d2, [0, 10, 20, 30, 40])).toHaveLength(0);
    const d3 = Float64Array.from({ length: 5 }, (_, i) => i * 10000);
    expect(findClimbs(d3, [0, 100, 200, 300, 400])).toHaveLength(0);
  });
});

describe('computeStats / windowStats', () => {
  const n = 241;
  const d = Float64Array.from({ length: n }, (_, i) => i * 100);
  const e = Float32Array.from(d, (_, i) => (i <= 120 ? i * 5 : 600 - (i - 120) * 5));
  const pts = toPoints(d, e);
  it('computeStats', () => {
    const s = computeStats(pts);
    expect(s.totalDistance).toBe(24000);
    expect(s.ascent).toBeCloseTo(600, 0);
    expect(s.descent).toBeCloseTo(600, 0);
    expect(s.maxElev).toBe(600);
    expect(s.maxElevAt).toBe(12000);
    expect(s.minElev).toBe(0);
    expect(s.maxGrade).toBeGreaterThan(4.9);
    expect(s.minGrade).toBeLessThan(-4.9);
    expect(() => computeStats([])).toThrow();
  });
  it('windowStats', () => {
    const w = windowStats(pts, 0, 6000)!;
    expect(w.ascent).toBeCloseTo(300, 0);
    expect(w.net).toBeCloseTo(300, 0);
    expect(w.highest.e).toBe(300);
    const w2 = windowStats(pts, 10000, 14000)!;
    expect(w2.highest.e).toBe(600);
    expect(w2.ascent).toBeCloseTo(100, 0);
    expect(w2.descent).toBeCloseTo(100, 0);
    expect(windowStats([], 0, 1)).toBeNull();
  });
});
