// Where Valhalla's trace_attributes edges lie along OUR route. The edges' `begin/end_shape_index` count points of the
// answer's own `shape` (the matched path), not of the line we sent: when Valhalla snapped the line (an OSRM/ORS route,
// a GPX, or a route its edge walk could not follow) that shape has other points, and reading the indexes against our
// points put every limit change too late along the route. Pure.
import type { LngLat } from '../types';
import { cumulativeDistances } from '../util/geo';

/** Google's polyline decoding at 1e6 precision (Valhalla's `polyline6`), [lng, lat] out. */
export function decodePolyline6(s: string): LngLat[] {
  const out: LngLat[] = [];
  let i = 0, lat = 0, lng = 0;
  const next = (): number | null => {
    let r = 0, shift = 0, b: number;
    do {
      if (i >= s.length) return null;
      b = s.charCodeAt(i++) - 63;
      r |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return r & 1 ? ~(r >>> 1) : r >>> 1;
  };
  while (i < s.length) {
    const a = next(), b = next();
    if (a === null || b === null) break;
    lat += a; lng += b;
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A function from a point index of the answer's shape to meters along our route. `d` is the cumulative distance
 * (along the whole route) of the points we sent. Anchors: each matched input point sits on edge `edge_index` at
 * `distance_along_edge` (0–1), which places it on the answer's shape; between anchors distances are interpolated.
 * With no shape in the answer the indexes are read against our own points (they are the same line then).
 */
export function shapeToRoute(json: Record<string, unknown>, d: ArrayLike<number>): (shapeIndex: number) => number {
  const own = (k: number): number => d[Math.max(0, Math.min(k, d.length - 1))]!;
  if (typeof json.shape !== 'string' || !Array.isArray(json.edges) || !Array.isArray(json.matched_points)) return own;
  const shapeD = cumulativeDistances(decodePolyline6(json.shape));
  if (shapeD.length < 2) return own;
  const at = (k: number): number => shapeD[Math.max(0, Math.min(Math.round(k), shapeD.length - 1))]!;
  const edges = json.edges as unknown[];

  // (meters along the answer's shape, meters along our route), both increasing
  const sx: number[] = [], rx: number[] = [];
  const mp = json.matched_points as unknown[];
  for (let i = 0; i < mp.length && i < d.length; i++) {
    const m = mp[i];
    if (!isRecord(m) || typeof m.edge_index !== 'number' || m.type === 'unmatched') continue;
    const e = edges[m.edge_index];
    if (!isRecord(e) || typeof e.begin_shape_index !== 'number' || typeof e.end_shape_index !== 'number') continue;
    const f = typeof m.distance_along_edge === 'number' ? Math.max(0, Math.min(1, m.distance_along_edge)) : 0;
    const s = at(e.begin_shape_index) + f * (at(e.end_shape_index) - at(e.begin_shape_index));
    const r = d[i]!;
    if (sx.length && (s < sx.at(-1)! || r < rx.at(-1)!)) continue;
    sx.push(s); rx.push(r);
  }
  if (sx.length < 2) return own;

  return (k: number): number => {
    const s = at(k);
    if (s <= sx[0]!) return Math.max(rx[0]! - (sx[0]! - s), d[0]!);
    const n = sx.length - 1;
    if (s >= sx[n]!) return Math.min(rx[n]! + (s - sx[n]!), d[d.length - 1]!);
    let lo = 0, hi = n;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (sx[mid]! <= s) lo = mid; else hi = mid; }
    const span = sx[hi]! - sx[lo]!;
    return span > 0 ? rx[lo]! + ((s - sx[lo]!) / span) * (rx[hi]! - rx[lo]!) : rx[lo]!;
  };
}
