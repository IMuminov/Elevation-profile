import type { LngLat } from '../types';
import { EARTH_R, haversine, interpolate } from './geo';

export interface Resampled {
  d: Float64Array;
  pts: LngLat[];
}

/** Emit a point every `step` meters along the polyline; always includes the final point. */
export function resampleLine(coords: LngLat[], step: number): Resampled {
  if (coords.length < 2) throw new Error('resampleLine needs at least 2 coordinates');
  if (!(step > 0)) throw new Error('step must be positive');
  const dOut: number[] = [];
  const pOut: LngLat[] = [];
  let segStart = 0;
  let next = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]!;
    const b = coords[i]!;
    const len = haversine(a, b);
    if (len === 0) continue;
    const segEnd = segStart + len;
    while (next <= segEnd + 1e-9) {
      dOut.push(next);
      pOut.push(interpolate(a, b, Math.min(1, (next - segStart) / len)));
      next += step;
    }
    segStart = segEnd;
  }
  if (dOut.length === 0) throw new Error('Route has zero length');
  const last = dOut[dOut.length - 1]!;
  if (segStart - last > 1e-6) {
    dOut.push(segStart);
    pOut.push(coords[coords.length - 1]!);
  }
  return { d: Float64Array.from(dOut), pts: pOut };
}

export interface NearestResult {
  index: number;
  t: number;
  point: LngLat;
  offset: number;
}

/** Nearest point on pts[fromIdx..toIdx] to p, using a local equirectangular projection centred on p. */
export function nearestPointOnPolyline(
  pts: LngLat[],
  p: LngLat,
  fromIdx = 0,
  toIdx = pts.length - 1,
): NearestResult {
  const kLat = (Math.PI / 180) * EARTH_R;
  const kLng = kLat * Math.cos((p[1] * Math.PI) / 180);
  let best: NearestResult | null = null;
  let bestD2 = Infinity;
  const lo = Math.max(0, fromIdx);
  const hi = Math.min(pts.length - 1, toIdx);
  if (hi <= lo) {
    const only = pts[lo];
    if (!only) throw new Error('empty polyline');
    return { index: lo, t: 0, point: only, offset: haversine(only, p) };
  }
  for (let i = lo; i < hi; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const ax = (a[0] - p[0]) * kLng;
    const ay = (a[1] - p[1]) * kLat;
    const bx = (b[0] - p[0]) * kLng;
    const by = (b[1] - p[1]) * kLat;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const cx = ax + dx * t;
    const cy = ay + dy * t;
    const d2 = cx * cx + cy * cy;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = { index: i, t, point: interpolate(a, b, t), offset: Math.sqrt(d2) };
    }
  }
  return best!;
}

/** Largest i with d[i] <= dist, clamped to [0, n-1]. */
export function indexAtDistance(d: ArrayLike<number>, dist: number): number {
  let lo = 0;
  let hi = d.length - 1;
  if (dist <= d[0]!) return 0;
  if (dist >= d[hi]!) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (d[mid]! <= dist) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function pointAtDistance(d: ArrayLike<number>, pts: LngLat[], dist: number): LngLat {
  const i = indexAtDistance(d, dist);
  if (i >= pts.length - 1) return pts[pts.length - 1]!;
  const span = d[i + 1]! - d[i]!;
  const t = span <= 0 ? 0 : Math.max(0, Math.min(1, (dist - d[i]!) / span));
  return interpolate(pts[i]!, pts[i + 1]!, t);
}
