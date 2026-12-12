// Design G8 (pure): the signed grade strip under the elevation profile. A climb and a descent of the same steepness get
// opposed hues (climb = power, descent = brakes), stronger when steeper; flat is neutral.
import { GRADE_STRIP } from '../config';

/** −2 strong descent, −1 soft descent, 0 flat, 1 soft climb, 2 strong climb. */
export type SignedGradeClass = -2 | -1 | 0 | 1 | 2;

export function signedGradeClass(pct: number, flatPct: number = GRADE_STRIP.flatPct, steepPct: number = GRADE_STRIP.steepPct): SignedGradeClass {
  if (!Number.isFinite(pct)) return 0;
  const a = Math.abs(pct);
  if (a < flatPct) return 0;
  const k = a < steepPct ? 1 : 2;
  return (pct > 0 ? k : -k) as SignedGradeClass;
}

/**
 * The class of each of `n` equal bins over [from, to]: the mean grade of the profile under the bin, each span between
 * two samples weighted by how much of it lies in the bin (a span's grade is the mean of its two samples' grades).
 * A bin with no profile under it is null.
 */
export function gradeStripBins(xs: ArrayLike<number>, grades: ArrayLike<number>, from: number, to: number, n: number): (SignedGradeClass | null)[] {
  if (!(n > 0) || !(to > from)) return [];
  const w = (to - from) / n;
  const sum = new Float64Array(n), len = new Float64Array(n);
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = Math.max(xs[i]!, from), b = Math.min(xs[i + 1]!, to);
    if (!(b > a)) continue;
    const g = (grades[i]! + grades[i + 1]!) / 2;
    if (!Number.isFinite(g)) continue;
    for (let k = Math.max(0, Math.floor((a - from) / w)); k < n && from + k * w < b; k++) {
      const part = Math.min(b, from + (k + 1) * w) - Math.max(a, from + k * w);
      if (part > 0) { sum[k] = sum[k]! + g * part; len[k] = len[k]! + part; }
    }
  }
  return Array.from({ length: n }, (_, k) => (len[k]! > 0 ? signedGradeClass(sum[k]! / len[k]!) : null));
}
