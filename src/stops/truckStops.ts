// Pilot / Flying J truck stops: the bundled list (public/stops/), the ones along a route, and the ones the owner has
// filled up at (a fill-up's GPS point near the stop, or its place text naming the store number). Pure.
import type { Fillup } from '../fuel/fillups';
import type { LngLat } from '../types';
import { EARTH_R, haversine } from '../util/geo';

export type StopBrand = 'pilot' | 'flyingj';
export interface TruckStop {
  /** The chain's store number ("386"). */
  ref: string;
  brand: StopBrand;
  name: string;
  lngLat: LngLat;
  street: string;
  city: string;
  state: string;
}
export interface StopOnRoute {
  stop: TruckStop;
  /** Distance along the route to the nearest point (m). */
  alongM: number;
  /** Straight-line distance from the route line (m). */
  offM: number;
}
export interface StopVisits {
  count: number;
  /** The newest matched fill-up (they are newest first). */
  last: Fillup;
}

const str = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** The bundled file -> stops. Rows that are not valid are dropped. */
export function parseStops(raw: unknown): TruckStop[] {
  const rows = typeof raw === 'object' && raw !== null ? (raw as { stops?: unknown }).stops : undefined;
  if (!Array.isArray(rows)) return [];
  const out: TruckStop[] = [];
  for (const r of rows as unknown[]) {
    if (!Array.isArray(r)) continue;
    const [lng, lat, ref, b, name, street, city, state] = r as unknown[];
    if (!num(lng) || !num(lat) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (b !== 'P' && b !== 'F')) continue;
    const brand: StopBrand = b === 'P' ? 'pilot' : 'flyingj';
    out.push({
      ref: str(ref),
      brand,
      name: str(name) || (brand === 'pilot' ? 'Pilot Travel Center' : 'Flying J Travel Center'),
      lngLat: [lng, lat],
      street: str(street),
      city: str(city),
      state: str(state),
    });
  }
  return out;
}

const RAD = Math.PI / 180;

/**
 * The stops within `corridorM` of the route line, in driving order. Local flat projection per segment (fine at the
 * scale of a corridor); a stop is placed at its nearest point on the line.
 */
export function stopsAlongRoute(coords: readonly LngLat[], stops: readonly TruckStop[], corridorM: number): StopOnRoute[] {
  if (coords.length < 2 || !stops.length) return [];
  let [w, s, e, n] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of coords) {
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  const padLat = corridorM / (EARTH_R * RAD);
  const padLng = padLat / Math.max(0.05, Math.cos(Math.max(Math.abs(s), Math.abs(n)) * RAD));
  const near = stops.filter((st) => st.lngLat[0] >= w - padLng && st.lngLat[0] <= e + padLng && st.lngLat[1] >= s - padLat && st.lngLat[1] <= n + padLat);
  if (!near.length) return [];
  const cum = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) cum[i] = cum[i - 1]! + haversine(coords[i - 1]!, coords[i]!);
  const out: StopOnRoute[] = [];
  for (const stop of near) {
    const [px, py] = stop.lngLat;
    let best = Infinity;
    let along = 0;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1]!, b = coords[i]!;
      // cheap reject: both ends far off in latitude
      if (Math.min(a[1], b[1]) - py > padLat || py - Math.max(a[1], b[1]) > padLat) continue;
      const k = Math.cos(((a[1] + b[1]) / 2) * RAD) * EARTH_R * RAD;
      const m = EARTH_R * RAD;
      const bx = (b[0] - a[0]) * k, by = (b[1] - a[1]) * m;
      const qx = (px - a[0]) * k, qy = (py - a[1]) * m;
      const len2 = bx * bx + by * by;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (qx * bx + qy * by) / len2)) : 0;
      const d = Math.hypot(qx - t * bx, qy - t * by);
      if (d < best) {
        best = d;
        along = cum[i - 1]! + t * (cum[i]! - cum[i - 1]!);
      }
    }
    if (best <= corridorM) out.push({ stop, alongM: along, offM: best });
  }
  return out.sort((x, y) => x.alongM - y.alongM);
}

/** "Pilot #386", "Flying J 735", "pilot flying j store 1234" -> the store number named in a place text, else null. */
export function storeNumberIn(label: string | null): string | null {
  if (!label) return null;
  const m = /(?:pilot|flying\s*j)[^#\d]{0,25}(?:#|no\.?\s*|store\s*)?\s*(\d{2,5})\b/i.exec(label);
  return m ? String(Number(m[1])) : null;
}

/** The id of a stop for keying (brand and store number, or its position when it has no number). */
export const stopKey = (s: TruckStop): string => (s.ref ? `${s.brand}:${s.ref}` : `${s.brand}@${s.lngLat[0]},${s.lngLat[1]}`);

/**
 * The stops the owner filled up at, by `stopKey`: a fill-up with a GPS point within `radiusM` of a stop (the nearest
 * one, when two are close), else one whose place text names a Pilot / Flying J store number. `fillups` newest first.
 */
export function visitedStops(stops: readonly TruckStop[], fillups: readonly Fillup[], radiusM: number): Map<string, StopVisits> {
  const out = new Map<string, StopVisits>();
  const byRef = new Map<string, TruckStop>();
  for (const s of stops) if (s.ref && !byRef.has(s.ref)) byRef.set(s.ref, s);
  const padLat = radiusM / (EARTH_R * RAD);
  for (const f of fillups) {
    let hit: TruckStop | undefined;
    const { lat, lng, label } = f.location;
    if (lat !== null && lng !== null) {
      const p: LngLat = [lng, lat];
      let best = radiusM;
      for (const s of stops) {
        if (Math.abs(s.lngLat[1] - lat) > padLat) continue;
        const d = haversine(p, s.lngLat);
        if (d <= best) { best = d; hit = s; }
      }
    }
    if (!hit) {
      const ref = storeNumberIn(label);
      if (ref) hit = byRef.get(ref);
    }
    if (!hit) continue;
    const k = stopKey(hit);
    const v = out.get(k);
    if (v) v.count++;
    else out.set(k, { count: 1, last: f });
  }
  return out;
}
