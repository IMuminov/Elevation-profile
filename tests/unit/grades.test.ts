import { describe, expect, it } from 'vitest';
import { computeGrades, findSteepSections, gradeClass, gradeColor } from '../../src/profile/grades';

const mk = (n: number, step: number, fn: (d: number) => number) => {
  const d = Float64Array.from({ length: n }, (_, i) => i * step);
  const e = Float32Array.from(d, fn);
  return { d, e };
};

describe('computeGrades', () => {
  it('a 5% ramp yields 5% in the interior and edges', () => {
    const { d, e } = mk(100, 25, (x) => 100 + 0.05 * x);
    const g = computeGrades(d, e);
    for (let i = 0; i < g.length; i++) expect(g[i]).toBeCloseTo(5, 2);
  });
  it('preserves a sustained descent without clipping', () => {
    const { d, e } = mk(50, 25, (x) => 1000 - 0.5 * x);
    expect(computeGrades(d, e)[20]).toBe(-50);
  });
  it('resists an isolated 80 m terrain error on a sustained climb', () => {
    const { d, e } = mk(101, 25, x => 100 + 0.06 * x);
    e[50]! += 80;
    for (const value of computeGrades(d, e)) expect(value).toBeCloseTo(6, 2);
  });
  it('handles tiny input', () => {
    expect(computeGrades(Float64Array.of(0), Float32Array.of(5)).length).toBe(1);
  });
});

describe('grade classes', () => {
  it('boundaries', () => {
    expect(gradeClass(1.99)).toBe(0);
    expect(gradeClass(2)).toBe(1);
    expect(gradeClass(-4)).toBe(2);
    expect(gradeClass(6)).toBe(3);
    expect(gradeClass(8)).toBe(4);
    expect(gradeClass(-20)).toBe(4);
    expect(gradeColor(0)).toBe('#2e7d32');
    expect(gradeColor(9)).toBe('#c62828');
  });
});

describe('findSteepSections', () => {
  const profileOf = (segments: Array<[length: number, grade: number]>, step = 25) => {
    const e: number[] = [100];
    for (const [len, g] of segments) {
      const k = Math.round(len / step);
      for (let i = 0; i < k; i++) e.push(e[e.length - 1]! + (g / 100) * step);
    }
    const d = Float64Array.from(e, (_, i) => i * step);
    const ev = Float32Array.from(e);
    return { d, e: ev, g: computeGrades(d, ev) };
  };
  it('finds a 1 km 6% climb', () => {
    const p = profileOf([
      [1000, 0],
      [1000, 6],
      [1000, 0],
    ]);
    const s = findSteepSections(p.d, p.g, p.e);
    expect(s).toHaveLength(1);
    expect(s[0]!.avgGrade).toBeGreaterThan(4.5);
    expect(s[0]!.gain).toBeGreaterThan(40);
    expect(s[0]!.maxGrade).toBeLessThanOrEqual(6.01);
  });
  it('ignores a 600 m 4.5% climb', () => {
    const p = profileOf([
      [1000, 0],
      [600, 4.5],
      [1000, 0],
    ]);
    expect(findSteepSections(p.d, p.g, p.e)).toHaveLength(0);
  });
  it('finds a long 4.2% grade via the second rule', () => {
    const p = profileOf([
      [500, 0],
      [2500, 4.2],
      [500, 0],
    ]);
    expect(findSteepSections(p.d, p.g, p.e)).toHaveLength(1);
  });
  it('merges same-sign runs separated by < 200 m, keeps opposite signs apart', () => {
    const step = 25;
    const n = 120;
    const d = Float64Array.from({ length: n }, (_, i) => i * step);
    const e = Float32Array.from(d, () => 0);
    const g = Float32Array.from(d, (_, i) =>
      i < 40 || (i >= 46 && i < 80) ? 6 : i >= 80 && i < 119 ? -6 : 0,
    );
    const s = findSteepSections(d, g, e);
    expect(s).toHaveLength(2);
    expect(s[0]!.startD).toBe(0);
    expect(s[0]!.endD).toBe(79 * step);
    expect(s[1]!.avgGrade === 0 || s[1]!.maxGrade < 0).toBe(true);
  });
  it('does not merge runs 300 m apart', () => {
    const step = 25;
    const d = Float64Array.from({ length: 100 }, (_, i) => i * step);
    const e = Float32Array.from(d, () => 0);
    const g = Float32Array.from(d, (_, i) => (i < 40 || (i >= 52 && i < 92) ? 6 : 0));
    expect(findSteepSections(d, g, e)).toHaveLength(2);
  });
});
