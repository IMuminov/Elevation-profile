import { CLIMB_MAX_DIP_M, CLIMB_MIN_AVG_GRADE, CLIMB_MIN_GAIN_M, HYSTERESIS_M } from '../config';
import type { ProfilePoint, ProfileStats, Segment } from '../types';
import { indexAtDistance } from '../util/polyline';

export function ascentDescent(
  e: ArrayLike<number>,
  threshold = HYSTERESIS_M,
): { ascent: number; descent: number } {
  let ascent = 0;
  let descent = 0;
  if (e.length === 0) return { ascent, descent };
  let ref = e[0]!;
  for (let i = 1; i < e.length; i++) {
    const v = e[i]!;
    if (v - ref >= threshold) {
      ascent += v - ref;
      ref = v;
    } else if (ref - v >= threshold) {
      descent += ref - v;
      ref = v;
    }
  }
  return { ascent, descent };
}

export function computeStats(points: ProfilePoint[]): ProfileStats {
  const first = points[0];
  if (!first) throw new Error('empty profile');
  const { ascent, descent } = ascentDescent(points.map((p) => p.e));
  let minE = first;
  let maxE = first;
  let maxG = first;
  let minG = first;
  for (const p of points) {
    if (p.e < minE.e) minE = p;
    if (p.e > maxE.e) maxE = p;
    if (p.grade > maxG.grade) maxG = p;
    if (p.grade < minG.grade) minG = p;
  }
  return {
    totalDistance: points[points.length - 1]!.d,
    ascent,
    descent,
    minElev: minE.e,
    maxElev: maxE.e,
    minElevAt: minE.d,
    maxElevAt: maxE.d,
    maxGrade: maxG.grade,
    maxGradeAt: maxG.d,
    minGrade: minG.grade,
    minGradeAt: minG.d,
  };
}

export interface ClimbRules {
  minGain: number;
  minAvgGrade: number;
  maxDip: number;
}

const PEAK_EPS = 0.05; // metres; ignore float noise on plateaus so a climb ends where it stops rising

const DEFAULT_RULES: ClimbRules = {
  minGain: CLIMB_MIN_GAIN_M,
  minAvgGrade: CLIMB_MIN_AVG_GRADE,
  maxDip: CLIMB_MAX_DIP_M,
};

export function findClimbs(
  d: ArrayLike<number>,
  e: ArrayLike<number>,
  rules: Partial<ClimbRules> = {},
  grade?: ArrayLike<number>,
): Segment[] {
  const { minGain, minAvgGrade, maxDip } = { ...DEFAULT_RULES, ...rules };
  const out: Segment[] = [];
  const n = e.length;
  if (n < 2) return out;
  const close = (s: number, p: number) => {
    const gain = e[p]! - e[s]!;
    const len = d[p]! - d[s]!;
    if (len <= 0 || gain < minGain) return;
    const avg = (100 * gain) / len;
    if (avg < minAvgGrade) return;
    let maxG = avg;
    if (grade) {
      maxG = -Infinity;
      for (let k = s; k <= p; k++) maxG = Math.max(maxG, grade[k]!);
    }
    out.push({ startD: d[s]!, endD: d[p]!, startE: e[s]!, endE: e[p]!, gain, avgGrade: avg, maxGrade: maxG });
  };
  let s = 0;
  let p = 0;
  for (let i = 1; i < n; i++) {
    const v = e[i]!;
    if (p === s) {
      if (v <= e[s]!) {
        s = i;
        p = i;
      } else if (v > e[p]! + PEAK_EPS) p = i;
      continue;
    }
    if (v > e[p]! + PEAK_EPS) p = i;
    else if (e[p]! - v > maxDip) {
      close(s, p);
      s = i;
      p = i;
    }
  }
  if (p !== s) close(s, p);
  return out;
}

export function findDescents(
  d: ArrayLike<number>,
  e: ArrayLike<number>,
  rules: Partial<ClimbRules> = {},
  grade?: ArrayLike<number>,
): Segment[] {
  const neg = Float64Array.from(e as ArrayLike<number>, (v) => -v);
  const negG = grade ? Float64Array.from(grade as ArrayLike<number>, (v) => -v) : undefined;
  return findClimbs(d, neg, rules, negG).map((c) => ({
    startD: c.startD,
    endD: c.endD,
    startE: -c.startE,
    endE: -c.endE,
    gain: -c.gain,
    avgGrade: -c.avgGrade,
    maxGrade: -c.maxGrade,
  }));
}

export interface WindowStats {
  fromD: number;
  toD: number;
  ascent: number;
  descent: number;
  net: number;
  highest: { d: number; e: number };
  lowest: { d: number; e: number };
  steepest: { d: number; grade: number };
}

export function windowStats(points: ProfilePoint[], fromD: number, toD: number): WindowStats | null {
  if (points.length === 0) return null;
  const ds = points.map((p) => p.d);
  const a = indexAtDistance(ds, Math.min(fromD, toD));
  const b = Math.max(a, indexAtDistance(ds, Math.max(fromD, toD)));
  const slice = points.slice(a, b + 1);
  const first = slice[0]!;
  const last = slice[slice.length - 1]!;
  const { ascent, descent } = ascentDescent(slice.map((p) => p.e));
  let hi = first;
  let lo = first;
  let steep = first;
  for (const p of slice) {
    if (p.e > hi.e) hi = p;
    if (p.e < lo.e) lo = p;
    if (Math.abs(p.grade) > Math.abs(steep.grade)) steep = p;
  }
  return {
    fromD: first.d,
    toD: last.d,
    ascent,
    descent,
    net: last.e - first.e,
    highest: { d: hi.d, e: hi.e },
    lowest: { d: lo.d, e: lo.e },
    steepest: { d: steep.d, grade: steep.grade },
  };
}
