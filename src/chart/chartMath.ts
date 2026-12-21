import type { ProfilePoint } from '../types';
import { indexAtDistance } from '../util/polyline';

/** Inclusive index range [i0, i1] of xs covering [min, max] (one extra point each side when available). */
export function visibleRange(xs: ArrayLike<number>, min: number, max: number): [number, number] {
  const n = xs.length;
  if (n === 0) return [0, -1];
  const lowerBound = (v: number) => {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const i0 = Math.max(0, lowerBound(min) - 1);
  const i1 = Math.min(n - 1, lowerBound(max));
  return [i0, Math.max(i0, i1)];
}

/** Elevation interpolated at distance d (meters). */
export function elevationAt(points: ProfilePoint[], d: number): number {
  if (points.length === 0) return NaN;
  const i = indexAtDistance(
    points.map((p) => p.d),
    d,
  );
  const a = points[i]!;
  const b = points[i + 1];
  if (!b || b.d <= a.d) return a.e;
  const t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)));
  return a.e + (b.e - a.e) * t;
}

/** Smoothed signed grade (%) interpolated at distance d; NaN outside the profile or without data. */
export function gradeAt(points: ProfilePoint[], d: number): number {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || !Number.isFinite(d) || d < first.d || d > last.d) return NaN;
  const i = indexAtDistance(
    points.map((p) => p.d),
    d,
  );
  const a = points[i]!;
  const b = points[i + 1];
  if (!b || b.d <= a.d) return a.grade;
  const t = Math.max(0, Math.min(1, (d - a.d) / (b.d - a.d)));
  return a.grade + (b.grade - a.grade) * t;
}

/** Elevation change (m) over the next `meters` from distance d, clamped to the route end. */
export function gainOverNext(points: ProfilePoint[], d: number, meters: number): number {
  const last = points.at(-1);
  if (!last) return 0;
  const end = Math.min(last.d, d + meters);
  return elevationAt(points, end) - elevationAt(points, d);
}

/** Clamp a window [start,end] into [0,total], preserving width when possible. */
export function clampWindow(start: number, end: number, total: number): [number, number] {
  const width = Math.min(Math.max(end - start, 1), total);
  let s = start;
  if (s < 0) s = 0;
  if (s + width > total) s = total - width;
  return [Math.max(0, s), Math.max(0, s) + width];
}

/**
 * Window [start,end] (meters) after the finger moved `dxPx` across a plot `widthPx` wide: the profile follows
 * the finger, so a swipe to the left (negative dx) shows what lies further along the route. Clamped to the route.
 */
export function panWindow(
  start: number,
  end: number,
  dxPx: number,
  widthPx: number,
  total: number,
): [number, number] {
  const mPerPx = (end - start) / Math.max(1, widthPx);
  return clampWindow(start - dxPx * mPerPx, end - dxPx * mPerPx, total);
}

/** Fling velocity after `dtMs` of exponential decay with time constant `tauMs`. */
export function decayVelocity(v: number, dtMs: number, tauMs: number): number {
  return v * Math.exp(-Math.max(0, dtMs) / Math.max(1, tauMs));
}

/**
 * Y range (display units) for a visible slice with padding. The range never spans less than `minSpan`
 * (default 1): a flat stretch is centred in a window of that height instead of being magnified.
 */
export function paddedRange(min: number, max: number, minSpan = 1): [number, number] {
  const span = max - min;
  if (span < minSpan) {
    const mid = (min + max) / 2;
    return [mid - minSpan / 2, mid + minSpan / 2];
  }
  return [min - span * 0.05, max + span * 0.1];
}

/** Linear interpolation of ys at x over ascending xs; clamps to the ends (NaN when empty). */
export function interpolateY(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  const n = Math.min(xs.length, ys.length);
  if (n === 0) return NaN;
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs[n - 1]!) return ys[n - 1]!;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! <= x) lo = mid;
    else hi = mid;
  }
  const x0 = xs[lo]!;
  const x1 = xs[hi]!;
  const t = x1 > x0 ? (x - x0) / (x1 - x0) : 0;
  return ys[lo]! + (ys[hi]! - ys[lo]!) * t;
}

/**
 * Subtle corner rounding (Chaikin corner cutting) of the polyline slice [i0, i1]. Each iteration replaces every
 * interior vertex by two points at `ratio` along its adjoining segments; the end points are kept so the line
 * still starts and ends on the data. Each new point carries the grade of the segment it lies on.
 */
export function smoothSlice(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  gs: ArrayLike<number>,
  i0: number,
  i1: number,
  iterations = 2,
  ratio = 0.25,
): { x: number[]; y: number[]; g: number[] } {
  let x: number[] = [];
  let y: number[] = [];
  let g: number[] = [];
  for (let i = i0; i <= i1; i++) {
    x.push(xs[i]!);
    y.push(ys[i]!);
    g.push(gs[i]!);
  }
  for (let it = 0; it < iterations && x.length > 2; it++) {
    const nx: number[] = [x[0]!];
    const ny: number[] = [y[0]!];
    const ng: number[] = [g[0]!];
    for (let i = 0; i < x.length - 1; i++) {
      const gi = g[i]!;
      if (i > 0) {
        nx.push(x[i]! + (x[i + 1]! - x[i]!) * ratio);
        ny.push(y[i]! + (y[i + 1]! - y[i]!) * ratio);
        ng.push(gi);
      }
      if (i < x.length - 2) {
        nx.push(x[i]! + (x[i + 1]! - x[i]!) * (1 - ratio));
        ny.push(y[i]! + (y[i + 1]! - y[i]!) * (1 - ratio));
        ng.push(gi);
      }
    }
    nx.push(x[x.length - 1]!);
    ny.push(y[y.length - 1]!);
    ng.push(g[g.length - 1]!);
    x = nx;
    y = ny;
    g = ng;
  }
  return { x, y, g };
}

/** Rounding step for the three dashboard labels: coarser for taller ranges, so the labels stay short and distinct. */
export function compactStep(span: number): number {
  if (span < 12) return 1;
  if (span < 60) return 5;
  if (span < 300) return 10;
  if (span < 1200) return 50;
  return 100;
}

/**
 * Y range for the three-label dashboard axis: the padded range, widened outward to a multiple of the step on both ends
 * with an even number of steps, so the middle label is exactly the arithmetic midpoint of the plotted bounds and every
 * label is a whole multiple of the step (distinct, readable). Works below sea level and for flat routes (min span).
 */
export function compactRange(min: number, max: number, minSpan = 1): [number, number] {
  const [p0, p1] = paddedRange(min, max, minSpan);
  const g = compactStep(p1 - p0);
  const lo = Math.floor(p0 / g) * g;
  const steps = Math.max(2, Math.ceil((p1 - lo) / g));
  const even = steps % 2 === 0 ? steps : steps + 1;
  return [lo, lo + even * g];
}

/** The three labelled levels of a range: bottom, arithmetic midpoint, top. */
export function threeSplits(min: number, max: number): [number, number, number] {
  return [min, (min + max) / 2, max];
}

/** Up to three distance labels: start, end and, when there is room for it, the midpoint. */
export function distanceSplits(min: number, max: number, plotWidthPx: number, labelWidthPx: number): number[] {
  if (!(max > min)) return [min];
  const midFits = plotWidthPx >= labelWidthPx * 4.5;
  return midFits ? [min, (min + max) / 2, max] : [min, max];
}

/** Dashboard axes: one label per axis, at the top of the elevation range and at the end of the distance range. */
export function endSplit(_min: number, max: number): number[] {
  return [max];
}

/**
 * Right edge (px) of the live elevation tag in the dashboard chart. The tag used to end `gapPx` left of the plot;
 * its centre is now `shift` times as far from the chart's left edge (1.5 = half as far again to the right).
 */
export function liveTagRight(plotLeft: number, tagWidth: number, gapPx: number, shift: number): number {
  const centre = plotLeft - gapPx - tagWidth / 2;
  return centre * shift + tagWidth / 2;
}

/** Left edge (px) of a tag `width` wide centred on `x`, kept inside [minLeft, maxRight]. */
export function clampedTagLeft(x: number, width: number, minLeft: number, maxRight: number): number {
  return Math.max(minLeft, Math.min(x - width / 2, maxRight - width));
}

/**
 * The widest free stretch [left, right] of the distance-label row: from the plot's left edge to the end label, minus
 * the running distance tag (when shown) and `padPx` around each label. The wider side of the tag wins.
 */
export function captionGap(
  plotLeft: number, endLabelLeft: number, tag: [number, number] | null, padPx: number,
): [number, number] {
  const right = endLabelLeft - padPx;
  if (!tag) return [plotLeft, Math.max(plotLeft, right)];
  const before: [number, number] = [plotLeft, Math.min(right, tag[0] - padPx)];
  const after: [number, number] = [Math.max(plotLeft, tag[1] + padPx), right];
  const w = (g: [number, number]) => g[1] - g[0];
  const best = w(after) >= w(before) ? after : before;
  return w(best) > 0 ? best : [best[0], best[0]];
}
