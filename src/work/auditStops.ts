// Part 13 audit: why a trip's pickup or delivery was or was not matched to a recorded stop. For each, whether its address
// was found and by which query, and the nearest recorded stop around the appointment (± `TRIP.link.loadSlackH`): its
// distance from the found place and its time from the appointment window. Distances and hours only, never a place.
import { TRIP } from '../config';
import type { Load } from '../loads/api';
import { stopInstant } from '../loads/time';
import type { LoadPlace, LoadPlaces } from '../trip/loadLink';
import type { Stop } from '../trip/types';
import { haversine } from '../util/geo';
import type { Trip, WorkModel } from './types';

export interface StopCheck {
  /** A recorded stop was matched to the load (shown only: the trip's times never come from it); else why not. */ matched: boolean;
  /** street | city | zip | — (address not found) | `no place` (the pipeline has not looked the load up). */ found: string;
  /** The nearest recorded stop around the appointment: km from the found place, hours outside the window (0: inside), its kind. */
  nearKm: number | null; nearH: number | null; nearKind: string | null; /** That stop's length, minutes. */ nearMin: number | null;
  /** Recorded stops around the appointment at all (any distance). */ around: number;
}
export interface TripStops { label: string; pickup: StopCheck; delivery: StopCheck }

const H = 3_600_000;
const gapTo = (a: number, b: number, from: number, to: number): number => (b < from ? from - b : a > to ? a - to : 0);

/** `stop`: the load's own stop, for the appointment window when the pipeline has not looked the load up. */
function check(p: LoadPlace | undefined, stop: Load['pickup'], stops: readonly Stop[], matched: boolean, linked?: Stop): StopCheck {
  const found = !p ? 'no place' : p.at ? (p.precision ?? 'street') : '—';
  const base: StopCheck = { matched, found, nearKm: null, nearH: null, nearKind: null, nearMin: null, around: 0 };
  const from = p ? p.fromTs : stopInstant(stop, 'start'), to = p ? p.toTs : stopInstant(stop, 'end');
  if (from === null || to === null) return base;
  const slack = TRIP.link.loadSlackH * H;
  const around = stops.filter((s) => gapTo(s.startTs, s.endTs, from, to) <= slack);
  base.around = around.length;
  if (!p?.at || !around.length) return base;
  // the stop it was matched to; else the nearest around the appointment
  const best = linked ? { s: linked, d: haversine(p.at, [linked.lng, linked.lat]) }
    : around.map((s) => ({ s, d: haversine(p.at!, [s.lng, s.lat]) })).sort((a, b) => a.d - b.d)[0]!;
  return { ...base, nearKm: best.d / 1000, nearH: gapTo(best.s.startTs, best.s.endTs, from, to) / H, nearKind: best.s.kind, nearMin: (best.s.endTs - best.s.startTs) / 60_000 };
}

/** Every recorded stop the model holds (the trips' and the gaps' tile the time from the first trip on), once each. */
export function allStops(m: WorkModel): Stop[] {
  const seen = new Set<string>();
  return [...m.trips.flatMap((t) => t.stops), ...m.gaps.flatMap((g) => g.stops)]
    .filter((s) => { const k = `${s.startTs}:${s.endTs}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.startTs - b.startTs);
}

const linkedOf = (stops: readonly Stop[], id: string, kind: 'pickup' | 'delivery'): Stop | undefined => stops.find((s) => s.loadId === id && s.kind === kind);

export function auditStops(m: WorkModel, places: readonly LoadPlaces[], label: (t: Trip) => string): TripStops[] {
  const stops = allStops(m);
  const byLoad = new Map(places.map((p) => [p.loadId, p]));
  return m.trips.filter((t) => t.status !== 'booked').map((t) => {
    const p = byLoad.get(t.id);
    return {
      label: label(t),
      pickup: check(p?.pickup, t.load.pickup, stops, !!linkedOf(stops, t.id, 'pickup'), linkedOf(stops, t.id, 'pickup')),
      delivery: check(p?.delivery, t.load.delivery, stops, !!linkedOf(stops, t.id, 'delivery'), linkedOf(stops, t.id, 'delivery')),
    };
  });
}
