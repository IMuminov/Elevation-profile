// Loads → geocoded places for linking (PLAN Part 5.2 inputs). Network is injected (`search`), so this is testable.
import { TRIP } from '../config';
import type { Place } from '../geocode/photon';
import type { Load, Stop as LoadStop } from '../loads/api';
import { hitInState, stopQueries } from '../loads/openRoute';
import { exactPinOf } from '../loads/pin';
import { placeName, placeOf } from '../loads/summary';
import { stopInstant, zoneForState } from '../loads/time';
import type { LngLat } from '../types';
import type { LoadPlace, LoadPlaces } from './loadLink';


/** Loads with a pickup or delivery window that could touch [from, to] (± the link slack). Loads with no readable date are left out. */
/** `max`: at most this many (a day view); the pipeline asks for every load of the recorded days (Part 13). */
export function relevantLoads(loads: readonly Load[], from: number, to: number, max: number = TRIP.ui.maxLoadsGeocoded): Load[] {
  const slack = TRIP.link.loadSlackH * 3_600_000;
  const near = (s: LoadStop | null): boolean => {
    const a = stopInstant(s, 'start'), b = stopInstant(s, 'end');
    return a !== null && b !== null && b >= from - slack && a <= to + slack;
  };
  return loads.filter((l) => near(l.pickup) || near(l.delivery)).slice(0, max);
}

export type Search = (q: string) => Promise<Place[]>;
/** Query → place (null: looked up, not found). One cache for the page's life. */
export type GeoCache = Map<string, LngLat | null>;

/** Which query found the place: the street address, the city centre or the ZIP centre (Part 13 audit). */
export type PlacePrecision = 'street' | 'city' | 'zip';

function precisionOf(stop: LoadStop | null, q: string): PlacePrecision {
  const p = placeOf(stop);
  if (p && q === `${p.city}, ${p.state}`) return 'city';
  return q === (stop?.zip ?? p?.zip ?? null) ? 'zip' : 'street';
}

/**
 * The first hit of the first query that has one in the stop's state (as `openRoute` does): a street name alone must never
 * put a shipper on a street of that name in another state, where no recorded stop would ever be near it (Part 13 audit).
 */
async function locate(stop: LoadStop | null, search: Search, cache: GeoCache, failed: { n: number }): Promise<{ at: LngLat; precision: PlacePrecision } | null> {
  const pin = exactPinOf(stop); // the bot's exact pin of the address: no lookup
  if (pin) return { at: pin.at, precision: 'street' };
  const state = placeOf(stop)?.state ?? null;
  for (const q of stopQueries(stop)) {
    if (cache.has(q)) { const hit = cache.get(q)!; if (hit) return { at: hit, precision: precisionOf(stop, q) }; continue; }
    try {
      const hits = await search(q);
      const hit = state ? hits.find((h) => hitInState(h.label, state)) : hits[0];
      cache.set(q, hit ? hit.lngLat : null);
      if (hit) return { at: hit.lngLat, precision: precisionOf(stop, q) };
    } catch {
      failed.n++; // a failed lookup is not cached: try again next time
    }
  }
  return null;
}

async function place(stop: LoadStop | null, search: Search, cache: GeoCache, failed: { n: number }): Promise<LoadPlace> {
  const p = placeOf(stop);
  const found = await locate(stop, search, cache, failed);
  return {
    at: found?.at ?? null, precision: found?.precision ?? null,
    fromTs: stopInstant(stop, 'start'), toTs: stopInstant(stop, 'end'),
    label: p ? placeName(p) : (stop?.address ?? 'unknown place'), tz: zoneForState(p?.state) ?? null,
  };
}

/** Geocodes each load's two stops, one after the other (a polite pace for the public geocoder). `failed` counts lookups that errored. */
export async function buildLoadPlaces(loads: readonly Load[], search: Search, cache: GeoCache = new Map()): Promise<{ places: LoadPlaces[]; failed: number }> {
  const failed = { n: 0 };
  const places: LoadPlaces[] = [];
  for (const l of loads) {
    const pickup = await place(l.pickup, search, cache, failed);
    const delivery = await place(l.delivery, search, cache, failed);
    places.push({ loadId: l.id, loadNo: l.loadNo, pickup, delivery });
  }
  return { places, failed: failed.n };
}
