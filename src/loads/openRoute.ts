// "Show route on map": geocode a load's two stops, fill the map's waypoints and go to the Map page.
import type { Place } from '../geocode/photon';
import type { Store } from '../state/store';
import { commitSlots, makeWaypoint } from '../state/waypoints';
import type { LngLat } from '../types';
import type { Load, Stop } from './api';
import { STATE_NAMES } from '../geocode/states';
import { exactPinOf } from './pin';
import { placeName, placeOf } from './summary';

export interface OpenRouteDeps {
  store: Store;
  search(q: string): Promise<Place[]>;
  showMap(): void;
  toast(message: string): void;
}

/** How exact a found stop is: its street address, only its city, or only its ZIP's centre. */
export type StopFound = 'address' | 'city' | 'zip';

/** The queries to try for one stop, best first, each with how exact a hit for it is. */
export function stopQueryList(stop: Stop | null): { q: string; kind: StopFound }[] {
  const out: { q: string; kind: StopFound }[] = [];
  const place = placeOf(stop);
  const zip = stop?.zip ?? place?.zip ?? null;
  if (stop?.street && place) out.push({ q: `${stop.street}, ${place.city}, ${place.state}${zip ? ` ${zip}` : ''}`, kind: 'address' });
  else if (stop?.address) out.push({ q: stop.address.replace(/\s+/g, ' ').trim(), kind: 'address' });
  if (place) out.push({ q: `${place.city}, ${place.state}`, kind: 'city' });
  if (zip) out.push({ q: zip, kind: 'zip' });
  return out.filter((x, i) => out.findIndex((y) => y.q === x.q) === i);
}

/** The queries to try for one stop, best first: the full address, "City, ST", then the ZIP centre. */
export function stopQueries(stop: Stop | null): string[] {
  return stopQueryList(stop).map((x) => x.q);
}

/** True when a search hit is in the state the stop says (full name or code in its label); unknown labels do not pass. */
export function hitInState(label: string, state: string): boolean {
  const name = Object.entries(STATE_NAMES).find(([, code]) => code === state.toUpperCase())?.[0];
  const parts = label.split(/,|·/).map((x) => x.trim().toLowerCase());
  return parts.some((x) => x === state.toLowerCase() || x === name?.toLowerCase());
}

/** The bot's exact pin of the address when it has one; otherwise the first hit that is really in the stop's state: a street
 *  number alone must never pull a stop into another state. */
export async function locate(stop: Stop | null, search: OpenRouteDeps['search']): Promise<{ at: LngLat; label: string; found: StopFound } | null> {
  const place = placeOf(stop);
  const pin = exactPinOf(stop);
  if (pin) return { at: pin.at, label: place ? placeName(place) : (stop?.address ?? 'Stop'), found: 'address' };
  for (const { q, kind } of stopQueryList(stop)) {
    try {
      const hits = await search(q);
      const hit = place ? hits.find((h) => hitInState(h.label, place.state)) : hits[0];
      if (hit) return { at: hit.lngLat, label: place ? placeName(place) : hit.label, found: kind };
    } catch {
      /* try the next query */
    }
  }
  return null;
}

/** Returns true when the route was set. A failure shows a toast and leaves the map's route alone. */
export async function openLoadRoute(load: Load, deps: OpenRouteDeps): Promise<boolean> {
  if (!stopQueries(load.pickup).length || !stopQueries(load.delivery).length) {
    deps.toast('This load has no pickup or delivery address to route.');
    return false;
  }
  const [from, to] = await Promise.all([locate(load.pickup, deps.search), locate(load.delivery, deps.search)]);
  if (!from || !to) {
    deps.toast(`Could not find the ${from ? 'delivery' : 'pickup'} address on the map.`);
    return false;
  }
  deps.store.set({ routeSource: { kind: 'load', loadId: load.id } });
  commitSlots(deps.store, { start: makeWaypoint(from.at, from.label), via: [], end: makeWaypoint(to.at, to.label) });
  deps.showMap();
  return true;
}
