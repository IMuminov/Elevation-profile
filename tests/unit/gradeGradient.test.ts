import { describe, expect, it } from 'vitest';
const C = ['#c1', '#c2', '#c3', '#c4', '#c5'];
import { MAX_GRADIENT_STOPS, buildGradeGradient } from '../../src/profile/gradeGradient';

const pts = (grades: number[], step = 100) => grades.map((grade, i) => ({ d: i * step, grade }));
const stopsOf = (expr: unknown[]) => {
  const flat = expr.slice(3);
  const out: Array<[number, string]> = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i] as number, flat[i + 1] as string]);
  return out;
};

describe('buildGradeGradient', () => {
  it('has the right head and spans 0..1', () => {
    const e = buildGradeGradient(pts([0, 0, 3, 3, 7, 7, -9, -9]), C);
    expect(e.slice(0, 3)).toEqual(['interpolate', ['linear'], ['line-progress']]);
    const s = stopsOf(e);
    expect(s[0]![0]).toBe(0);
    expect(s.at(-1)![0]).toBe(1);
    expect(s[0]![1]).toBe(C[0]);
  });
  it('emits crisp pairs only at class changes and is strictly increasing', () => {
    const s = stopsOf(buildGradeGradient(pts([0, 0, 3, 3, 7, 7, -9, -9]), C));
    for (let i = 1; i < s.length; i++) expect(s[i]![0]).toBeGreaterThan(s[i - 1]![0]);
    // 4 runs → 1 start + 3×2 boundary stops + 1 end
    expect(s).toHaveLength(8);
    expect(s[1]![1]).toBe(C[0]);
    expect(s[2]![1]).toBe(C[1]);
    expect(s.at(-1)![1]).toBe(C[4]);
  });
  it('handles a uniform route and degenerate input', () => {
    expect(stopsOf(buildGradeGradient(pts([1, 1, 1]), C))).toHaveLength(2);
    expect(stopsOf(buildGradeGradient([], C))).toEqual([
      [0, C[0]],
      [1, C[0]],
    ]);
  });
  it('caps the number of stops on noisy input and stays strictly increasing', () => {
    const grades = Array.from({ length: 6000 }, (_, i) => (i % 2 === 0 ? 0 : 7));
    const e = buildGradeGradient(pts(grades, 50), C);
    const s = stopsOf(e);
    expect(s.length).toBeLessThanOrEqual(MAX_GRADIENT_STOPS);
    expect(s[0]![0]).toBe(0);
    expect(s.at(-1)![0]).toBe(1);
    for (let i = 1; i < s.length; i++) expect(s[i]![0]).toBeGreaterThan(s[i - 1]![0]);
  });
});
