// The places the truck stands at most (Log → Driving), and what to call them: a load's own address, a listed Pilot or
// Flying J, else near, or so many miles from, the closest listed truck stop's city. Nothing is looked up on the network. Pure.
import { HABITS } from '../config';
import type { TruckStop } from '../stops/truckStops';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import { M_PER_MI } from '../util/units';
import type { Stay } from './days';

/** A shipper or receiver of a load, at its exact address. */
export interface KnownPlace { at: LngLat; name: string; city: string }
export interface PlaceName { name: string; city: string }
export interface Visited extends PlaceName { visits: number }

/** The nearest of `xs` within `maxM` (a rough box first: there are hundreds of stops). */
function nearest<T>(xs: readonly T[], at: (x: T) => LngLat, p: LngLat, maxM: number): T | null {
  const lat = maxM / 111_000, lng = lat / Math.max(0.2, Math.cos((p[1] * Math.PI) / 180));
  let best: T | null = null, bestM = maxM;
  for (const x of xs) {
    const q = at(x);
    if (Math.abs(q[1] - p[1]) > lat || Math.abs(q[0] - p[0]) > lng) continue;
    const d = haversine(p, q);
    if (d <= bestM) { best = x; bestM = d; }
  }
  return best;
}

export function placeName(p: LngLat, known: readonly KnownPlace[], stops: readonly TruckStop[]): PlaceName | null {
  const stop = nearest(stops, (s) => s.lngLat, p, HABITS.placeM);
  const load = nearest(known, (k) => k.at, p, HABITS.placeM);
  if (load && (!stop || haversine(p, load.at) <= haversine(p, stop.lngLat))) return { name: load.name, city: load.city };
  if (stop) return { name: stop.brand === 'pilot' ? 'Pilot' : 'Flying J', city: stop.city };
  const near = nearest(stops, (s) => s.lngLat, p, HABITS.farCityM);
  if (!near) return null;
  const m = haversine(p, near.lngLat);
  return { name: m <= HABITS.nearCityM ? `Near ${near.city}` : `${Math.round(m / M_PER_MI)} mi from ${near.city}`, city: near.state };
}

/** The places visited most since `sinceTs`, the most visits first; one visit is no habit. */
export function topPlaces(stays: readonly Stay[], sinceTs: number, name: (p: LngLat) => PlaceName | null): Visited[] {
  const groups: { at: LngLat; visits: number; s: number; last: number }[] = [];
  for (const x of stays) {
    if (x.startTs < sinceTs) continue;
    const p: LngLat = [x.lng, x.lat];
    const g = nearest(groups, (k) => k.at, p, HABITS.placeM), s = (x.endTs - x.startTs) / 1000;
    if (g) { g.visits++; g.s += s; g.last = x.startTs; } else groups.push({ at: p, visits: 1, s, last: x.startTs });
  }
  return groups.filter((g) => g.visits >= HABITS.placeMin).sort((a, b) => b.visits - a.visits || b.last - a.last)
    .flatMap((g) => { const n = name(g.at); return n ? [{ ...n, visits: g.visits }] : []; }).slice(0, HABITS.placeRows);
}
