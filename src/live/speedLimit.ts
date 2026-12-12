// Posted speed limits along the route (OpenStreetMap `maxspeed`, and `maxspeed:hgv` where trucks have a lower one, read
// through Valhalla's trace_attributes) and the limit at a point on it. Pure: the request body, the answer's parser,
// lookups and the "over the limit" test.
import { SPEED_LIMIT } from '../config';
import type { LngLat } from '../types';
import { cumulativeDistances } from '../util/geo';
import { M_PER_MI, type Units } from '../util/units';
import { shapeToRoute } from './traceShape';

/**
 * One stretch of the route with one posted limit (km/h), by distance along the route (meters). `truck`: the limit is
 * the road's truck limit (OSM `maxspeed:hgv`, lower than the general one), not the general posted limit.
 */
export interface LimitSpan { fromM: number; toM: number; kmh: number; truck?: boolean }

/**
 * The limits of one route; `route` is the route object they were read for (they are dropped when it changes).
 * `status`: still reading, read (spans may still have gaps), or nothing could be read.
 */
export interface SpeedLimits { route: unknown; spans: LimitSpan[]; status: 'loading' | 'ready' | 'failed' }

const KMH_PER_MPS = 3.6;

/** Route pieces short enough for one request: consecutive pieces share their end point. `start` is the index of the first point. */
export function chunkRoute(coords: readonly LngLat[], maxM: number = SPEED_LIMIT.chunkMaxM, maxPoints: number = SPEED_LIMIT.chunkMaxPoints): Array<{ start: number; coords: LngLat[] }> {
  if (coords.length < 2) return [];
  const d = cumulativeDistances(coords as LngLat[]);
  const out: Array<{ start: number; coords: LngLat[] }> = [];
  let start = 0;
  for (let i = 1; i < coords.length; i++) {
    const last = i === coords.length - 1;
    if (last || d[i + 1]! - d[start]! > maxM || i + 1 - start >= maxPoints) {
      out.push({ start, coords: coords.slice(start, i + 1) as LngLat[] });
      start = i;
    }
  }
  return out;
}

/** Google's polyline encoding at 1e6 precision (Valhalla's `polyline6`), [lng, lat] in. */
export function encodePolyline6(coords: readonly LngLat[]): string {
  let out = '';
  let pLat = 0, pLng = 0;
  const enc = (v: number): void => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 0x20) { out += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>>= 5; }
    out += String.fromCharCode(n + 63);
  };
  for (const [lng, lat] of coords) {
    const a = Math.round(lat * 1e6), b = Math.round(lng * 1e6);
    enc(a - pLat); enc(b - pLng);
    pLat = a; pLng = b;
  }
  return out;
}

/** The trace_attributes request for one piece of the route. */
export function traceBody(coords: readonly LngLat[]): string {
  return JSON.stringify({
    encoded_polyline: encodePolyline6(coords),
    shape_format: 'polyline6',
    costing: 'truck',
    // follow the router's own edges when the line came from it; snap to the map otherwise (OSRM, GPX)
    shape_match: 'walk_or_snap',
    // the shape and matched points place the edges on our route (traceShape.ts)
    filters: {
      attributes: ['edge.speed_limit', 'edge.truck_speed', 'edge.begin_shape_index', 'edge.end_shape_index', 'shape',
        'matched.edge_index', 'matched.distance_along_edge', 'matched.type'],
      action: 'include',
    },
  });
}

const validKmh = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= SPEED_LIMIT.maxKmh;

/**
 * The limit a truck drives by on one edge: the truck limit where the road has one (Valhalla's `truck_speed` is OSM
 * `maxspeed:hgv`; it is absent where that tag is) and it is lower, else the general posted limit. Null when neither.
 */
export function edgeLimit(speedLimit: unknown, truckSpeed: unknown): { kmh: number; truck: boolean } | null {
  const car = validKmh(speedLimit) ? speedLimit : null;
  const truck = validKmh(truckSpeed) ? truckSpeed : null;
  if (truck !== null && (car === null || truck < car)) return { kmh: truck, truck: true };
  return car === null ? null : { kmh: car, truck: false };
}

const sameLimit = (a: LimitSpan, kmh: number, truck: boolean): boolean => a.kmh === kmh && (a.truck ?? false) === truck;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The spans of one answer. `d` is the cumulative distance (meters along the whole route) of the piece's points; edges
 * with no posted limit leave a gap. Neighbouring spans with the same limit are joined.
 */
export function parseTrace(json: unknown, d: ArrayLike<number>): LimitSpan[] {
  if (!isRecord(json) || !Array.isArray(json.edges)) return [];
  const along = shapeToRoute(json, d);
  const out: LimitSpan[] = [];
  for (const e of json.edges as unknown[]) {
    if (!isRecord(e)) continue;
    const lim = edgeLimit(e.speed_limit, e.truck_speed), b = e.begin_shape_index, f = e.end_shape_index;
    if (!lim || typeof b !== 'number' || typeof f !== 'number') continue;
    const { kmh, truck } = lim;
    const fromM = along(b);
    const toM = along(f);
    if (!(toM > fromM)) continue;
    const prev = out.at(-1);
    if (prev && sameLimit(prev, kmh, truck) && fromM - prev.toM < 1) prev.toM = Math.max(prev.toM, toM);
    else out.push(truck ? { fromM, toM, kmh, truck } : { fromM, toM, kmh });
  }
  return out;
}

/** Joins the spans of consecutive pieces (already in route order). */
export function joinSpans(parts: readonly LimitSpan[][]): LimitSpan[] {
  const out: LimitSpan[] = [];
  for (const s of parts.flat()) {
    const prev = out.at(-1);
    if (prev && sameLimit(prev, s.kmh, s.truck ?? false) && s.fromM - prev.toM < 1) prev.toM = Math.max(prev.toM, s.toM);
    else out.push({ ...s });
  }
  return out;
}

/**
 * The limit (km/h) at `alongM`; in a gap with no posted limit, the last one before it is kept for `carryM` (short
 * unmapped bits, e.g. a bridge, should not make the sign blink). Null when unknown.
 */
export function limitAt(spans: readonly LimitSpan[], alongM: number, carryM: number = SPEED_LIMIT.carryM): number | null {
  return spanAt(spans, alongM, carryM)?.kmh ?? null;
}

/** The span whose limit applies at `alongM` (see limitAt), or null. */
export function spanAt(spans: readonly LimitSpan[], alongM: number, carryM: number = SPEED_LIMIT.carryM): LimitSpan | null {
  let lo = 0, hi = spans.length - 1, last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (spans[mid]!.fromM <= alongM) { last = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (last < 0) return null;
  const s = spans[last]!;
  return alongM <= s.toM + carryM ? s : null;
}

/** The sign's number: mph rounded to the 5 the US posts (105 km/h → 65), or km/h. */
export function signNumber(kmh: number, units: Units): number {
  if (units === 'metric') return Math.round(kmh);
  return Math.round((kmh * 1000) / M_PER_MI / 5) * 5;
}

/** The current speed in the sign's units, rounded (mph, or km/h in metric); null when unknown. */
export function speedNumber(speedMps: number | null, units: Units): number | null {
  if (speedMps === null || !Number.isFinite(speedMps)) return null;
  const v = units === 'metric' ? speedMps * KMH_PER_MPS : (speedMps * 3600) / M_PER_MI;
  return Math.max(0, Math.round(v));
}

/** Over the limit: the speed, in the sign's units, above the posted number by more than the tolerance. */
export function isOver(speedMps: number | null, kmh: number, units: Units, tolerance: number = SPEED_LIMIT.overBy): boolean {
  if (speedMps === null || !Number.isFinite(speedMps)) return false;
  const speed = units === 'metric' ? speedMps * KMH_PER_MPS : (speedMps * 3600) / M_PER_MI;
  return speed > signNumber(kmh, units) + tolerance;
}
