import { GRADE_CLASSES, GRADE_WINDOW_M, STEEP_MERGE_GAP_M, STEEP_RULES } from '../config';
import type { Segment } from '../types';

const MAX_ABS_GRADE = 25;

export function computeGrades(
  d: ArrayLike<number>,
  e: ArrayLike<number>,
  windowMeters = GRADE_WINDOW_M,
): Float32Array {
  const n = d.length;
  const out = new Float32Array(n);
  if (n < 2) return out;
  const step = (d[n - 1]! - d[0]!) / (n - 1);
  const h = Math.max(1, Math.round(windowMeters / 2 / (step || 1)));
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - h);
    const hi = Math.min(n - 1, i + h);
    const dd = d[hi]! - d[lo]!;
    const g = dd > 0 ? (100 * (e[hi]! - e[lo]!)) / dd : 0;
    out[i] = Math.max(-MAX_ABS_GRADE, Math.min(MAX_ABS_GRADE, g));
  }
  return out;
}

export function gradeClass(pct: number): number {
  const a = Math.abs(pct);
  for (let i = 0; i < GRADE_CLASSES.length; i++) {
    if (a < GRADE_CLASSES[i]!.max) return i;
  }
  return GRADE_CLASSES.length - 1;
}

export function gradeColor(pct: number): string {
  return GRADE_CLASSES[gradeClass(pct)]!.color;
}

interface Run {
  a: number;
  b: number;
  sign: 1 | -1;
}

export function findSteepSections(
  d: ArrayLike<number>,
  grade: ArrayLike<number>,
  e: ArrayLike<number>,
  rules: ReadonlyArray<{ minGrade: number; minLen: number }> = STEEP_RULES,
  mergeGap = STEEP_MERGE_GAP_M,
): Segment[] {
  const n = d.length;
  if (n < 2) return [];
  const step = (d[n - 1]! - d[0]!) / (n - 1);
  const runs: Run[] = [];
  for (const rule of rules) {
    let i = 0;
    while (i < n) {
      const g = grade[i]!;
      if (Math.abs(g) < rule.minGrade) {
        i++;
        continue;
      }
      const sign: 1 | -1 = g > 0 ? 1 : -1;
      let j = i;
      while (j + 1 < n && Math.abs(grade[j + 1]!) >= rule.minGrade && grade[j + 1]! > 0 === g > 0) j++;
      // each point stands for one step of road, so a run of k points covers (k) steps
      if (d[j]! - d[i]! + step >= rule.minLen) runs.push({ a: i, b: j, sign });
      i = j + 1;
    }
  }
  runs.sort((x, y) => x.a - y.a || x.b - y.b);
  const merged: Run[] = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.sign === r.sign && d[r.a]! - d[last.b]! < mergeGap) last.b = Math.max(last.b, r.b);
    else merged.push({ ...r });
  }
  return merged.map(({ a, b }) => {
    const startD = d[a]!;
    const endD = d[b]!;
    let maxG = 0;
    for (let k = a; k <= b; k++) if (Math.abs(grade[k]!) > Math.abs(maxG)) maxG = grade[k]!;
    const gain = e[b]! - e[a]!;
    return {
      startD,
      endD,
      startE: e[a]!,
      endE: e[b]!,
      gain,
      avgGrade: endD > startD ? (100 * gain) / (endD - startD) : maxG,
      maxGrade: maxG,
    };
  });
}
