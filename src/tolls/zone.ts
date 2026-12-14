import { TOLL_ZONE_CREDIT_M, TOLL_ZONE_EDGE_M, TOLL_ZONE_MIN_INSIDE_M, TOLL_ZONE_STEP_M } from '../config';
import type { LngLat } from '../types';
import { bearing } from '../util/geo';
import { nearestPointOnPolyline } from '../util/polyline';
import type { Charge, Loose } from './match';
import { quote, type RateQuote } from './tariff';
import type { ChargePoint, Facility, TollOptions, ZoneCredit } from './types';

/** in: inside a polygon (local streets); near: in a gap between polygons or just outside (excluded roadway); out: elsewhere. */
export type ZoneState = 'in' | 'near' | 'out';

const M_PER_DEG = 111_320;
const COMPASS = ['northbound', 'eastbound', 'southbound', 'westbound'];
const compass = (deg: number) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 90) % 4]!;

/** Pure: ray casting in plain lng/lat (the zone is a few km wide). */
export function pointInRing(p: LngLat, ring: LngLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Pure: shortest distance (m) from `p` to the ring's edges, in a local flat projection. */
export function distToRing(p: LngLat, ring: LngLat[]): number {
  const kx = M_PER_DEG * Math.cos((p[1] * Math.PI) / 180);
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const ax = (a[0] - p[0]) * kx;
    const ay = (a[1] - p[1]) * M_PER_DEG;
    const dx = (b[0] - a[0]) * kx;
    const dy = (b[1] - a[1]) * M_PER_DEG;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

type Box = [number, number, number, number];
const boxOf = (ring: LngLat[], padM: number): Box => {
  const lat = ring[0]![1];
  const px = padM / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  const py = padM / M_PER_DEG;
  return [
    Math.min(...ring.map((p) => p[0])) - px,
    Math.min(...ring.map((p) => p[1])) - py,
    Math.max(...ring.map((p) => p[0])) + px,
    Math.max(...ring.map((p) => p[1])) + py,
  ];
};
const inBox = (p: LngLat, b: Box) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];

/** Pure: the state of one location. */
export function zoneState(p: LngLat, polygons: LngLat[][], boxes: Box[] = polygons.map((r) => boxOf(r, TOLL_ZONE_EDGE_M))): ZoneState {
  let near = false;
  for (let i = 0; i < polygons.length; i++) {
    if (!inBox(p, boxes[i]!)) continue;
    if (pointInRing(p, polygons[i]!)) return 'in';
    if (!near && distToRing(p, polygons[i]!) <= TOLL_ZONE_EDGE_M) near = true;
  }
  return near ? 'near' : 'out';
}

export interface ZoneVisit {
  /** along-route distance (m) where the route enters a polygon from outside the zone: the charge */
  entry: number;
  /** where the stretch inside the zone area (polygons and the excluded roadways between them) containing it starts… */
  areaStart: number;
  /** …and ends (the route leaves the area); null = the route ends inside */
  areaEnd: number | null;
}

export interface ZoneTrace {
  visits: ZoneVisit[];
  /** along-route ranges inside the zone area, entered or not */
  area: Array<[number, number]>;
}

/**
 * Pure: entries into the zone along a route. A route that starts inside the area (polygons or excluded roadways) is
 * charged only after it leaves the area and comes back. Short stretches inside a polygon (TOLL_ZONE_MIN_INSIDE_M) are
 * offsets of an excluded roadway's geometry, not uses of local streets.
 */
export function traceZone(coords: LngLat[], cum: Float64Array, polygons: LngLat[][]): ZoneTrace {
  const boxes = polygons.map((r) => boxOf(r, TOLL_ZONE_EDGE_M));
  const all: Box = [
    Math.min(...boxes.map((b) => b[0])),
    Math.min(...boxes.map((b) => b[1])),
    Math.max(...boxes.map((b) => b[2])),
    Math.max(...boxes.map((b) => b[3])),
  ];
  const samples: Array<{ along: number; state: ZoneState }> = [];
  for (let i = 0; i < coords.length; i++) {
    const a = coords[i]!;
    const b = coords[i + 1];
    if (!b) {
      samples.push({ along: cum[i]!, state: zoneState(a, polygons, boxes) });
      break;
    }
    const segBox: Box = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    if (segBox[2] < all[0] || segBox[0] > all[2] || segBox[3] < all[1] || segBox[1] > all[3]) {
      samples.push({ along: cum[i]!, state: 'out' });
      continue;
    }
    const len = cum[i + 1]! - cum[i]!;
    const n = Math.max(1, Math.ceil(len / TOLL_ZONE_STEP_M));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      samples.push({ along: cum[i]! + t * len, state: zoneState([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], polygons, boxes) });
    }
  }
  // a brief brush with a polygon is not a use of local streets
  for (let i = 0; i < samples.length; ) {
    if (samples[i]!.state !== 'in') {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < samples.length && samples[j + 1]!.state === 'in') j++;
    const end = samples[j + 1]?.along ?? samples[j]!.along;
    if (end - samples[i]!.along < TOLL_ZONE_MIN_INSIDE_M) for (let k = i; k <= j; k++) samples[k]!.state = 'near';
    i = j + 1;
  }
  const visits: ZoneVisit[] = [];
  const area: Array<[number, number]> = [];
  let outside = samples[0]?.state === 'out';
  let start: number | null = null;
  let open: ZoneVisit | null = null;
  let last = 0;
  for (const s of samples) {
    if (s.state === 'out') {
      if (start != null) area.push([start, last]);
      if (open) open.areaEnd = last;
      start = null;
      open = null;
      outside = true;
    } else {
      start ??= s.along;
      if (s.state === 'in' && outside) {
        open = { entry: s.along, areaStart: start, areaEnd: null };
        visits.push(open);
        outside = false;
      }
    }
    last = s.along;
  }
  if (start != null) area.push([start, last]);
  return { visits, area };
}

export interface ZoneCharge {
  facility: Facility;
  at: LngLat;
  along: number;
  bearing: number;
  quote: RateQuote;
  note?: string;
}

const money = (x: number) => `$${x.toFixed(2)}`;
const cents = (x: number) => Math.round(x * 100) / 100;

/**
 * Pure: the charges of one zone facility on a route, with the largest crossing credit that applies to each entry.
 * `crossedAt(pointId)` is the along-route distance where the route crosses that charge point in its charged direction.
 */
export function zoneCharges(
  f: Facility,
  coords: LngLat[],
  cum: Float64Array,
  trace: ZoneTrace,
  options: TollOptions,
  timeAt: (along: number) => number,
  crossedAt: (pointId: string) => number | null,
): ZoneCharge[] {
  const out: ZoneCharge[] = [];
  for (const v of trace.visits) {
    const t = timeAt(v.entry);
    const q = quote(f, 'entry', '*', options, t);
    const i = indexAt(cum, v.entry);
    const at = coords[i]!;
    const dir = bearing(coords[Math.max(0, i - 1)]!, coords[Math.min(i + 1, coords.length - 1)]!);
    const eligible = (c: ZoneCredit): boolean =>
      c.entry.some((id) => {
        const a = crossedAt(id);
        return a != null && a <= v.entry && a >= v.areaStart - TOLL_ZONE_CREDIT_M;
      }) ||
      c.exit.some((id) => {
        const a = crossedAt(id);
        return a != null && v.areaEnd != null && a >= v.areaEnd && a <= v.areaEnd + TOLL_ZONE_CREDIT_M;
      });
    const credits = (f.zone?.credits ?? [])
      .filter(eligible)
      .map((c) => ({ c, amount: quote(f, c.id, '*', options, t).amount }))
      .filter((x): x is { c: ZoneCredit; amount: number } => x.amount != null)
      .sort((a, b) => b.amount - a.amount);
    const best = credits[0];
    if (q.amount == null || !best) {
      out.push({ facility: f, at, along: v.entry, bearing: dir, quote: q });
      continue;
    }
    const note =
      best.amount > 0
        ? `Includes the ${money(best.amount)} crossing credit (${best.c.label}); the charge before the credit is ${money(q.amount)}`
        : `No crossing credit for the ${best.c.label} at this time or with this payment (peak period and E-ZPass only)`;
    out.push({ facility: f, at, along: v.entry, bearing: dir, quote: { ...q, amount: cents(Math.max(0, q.amount - best.amount)) }, note });
  }
  return out;
}

/** Pure: index of the last coordinate at or before along-route distance `d`. */
export function indexAt(cum: Float64Array, d: number): number {
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cum[mid]! <= d) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Area charges (the NYC congestion relief zone): one charge per entry from outside, with its crossing credit. Flagged
 * stretches inside the zone area belong to the entry's charge, or are "No charge" when the route never entered it from
 * outside (it started inside).
 */
export function matchZones(
  facilities: Facility[],
  coords: LngLat[],
  cum: Float64Array,
  options: TollOptions,
  timeAt: (along: number) => number,
  crosses: (p: ChargePoint) => boolean,
  loose: Loose[],
  charges: Charge[],
): void {
  const crossedAt = (id: string): number | null => {
    for (const f of facilities) {
      const p = f.points?.find((x) => x.id === id);
      if (!p || !crosses(p)) continue;
      const n = nearestPointOnPolyline(coords, p.at);
      return cum[n.index]! + n.t * (cum[n.index + 1]! - cum[n.index]!);
    }
    return null;
  };
  for (const f of facilities) {
    if (f.kind !== 'zone' || !f.zone) continue;
    const trace = traceZone(coords, cum, f.zone.polygons);
    for (const z of zoneCharges(f, coords, cum, trace, options, timeAt, crossedAt)) {
      charges.push({ kind: 'zone', facility: f, direction: compass(z.bearing), from: z.along, to: z.along, quote: z.quote, names: [`${f.name}, entry`], note: z.note });
    }
    for (let i = loose.length - 1; i >= 0; i--) {
      const l = loose[i]!;
      if (!trace.area.some(([s, e]) => l.from <= e && s <= l.to)) continue;
      loose.splice(i, 1);
      if (trace.visits.some((v) => l.from <= (v.areaEnd ?? Infinity) && v.areaStart <= l.to)) continue;
      charges.push({
        kind: 'no-charge',
        facility: f,
        direction: compass(bearing(coords[indexAt(cum, l.from)]!, coords[indexAt(cum, l.to)]!)),
        from: l.from,
        to: l.to,
        quote: null,
        names: l.names,
        note: `This stretch lies in the ${f.name}, but the route does not enter it from outside here (no charge)`,
      });
    }
  }
}
