// "Show route on map": geocode a load's two stops, fill the map's waypoints and go to the Map page.
import type { Place } from '../geocode/photon';
import type { Store } from '../state/store';
import { commitSlots, makeWaypoint } from '../state/waypoints';
import type { LngLat } from '../types';
import type { Load, Stop } from './api';
import { STATE_NAMES } from '../geocode/states';
import { placeName, placeOf } from './summary';

export interface OpenRouteDeps {
  store: Store;
  search(q: string): Promise<Place[]>;
  showMap(): void;
  toast(message: string): void;
}

/** The queries to try for one stop, best first: the full address, "City, ST", then the ZIP centre. */
export function stopQueries(stop: Stop | null): string[] {
  const out: string[] = [];
  const place = placeOf(stop);
  const zip = stop?.zip ?? place?.zip ?? null;
  if (stop?.street && place) out.push(`${stop.street}, ${place.city}, ${place.state}${zip ? ` ${zip}` : ''}`);
  else if (stop?.address) out.push(stop.address.replace(/\s+/g, ' ').trim());
  if (place) out.push(`${place.city}, ${place.state}`);
  if (zip) out.push(zip);
  return out.filter((q, i) => out.indexOf(q) === i);
}

/** True when a search hit is in the state the stop says (full name or code in its label); unknown labels do not pass. */
export function hitInState(label: string, state: string): boolean {
  const name = Object.entries(STATE_NAMES).find(([, code]) => code === state.toUpperCase())?.[0];
  const parts = label.split(/,|·/).map((x) => x.trim().toLowerCase());
  return parts.some((x) => x === state.toLowerCase() || x === name?.toLowerCase());
}

/** The first hit that is really in the stop's state: a street number alone must never pull a stop into another state. */
export async function locate(stop: Stop | null, search: OpenRouteDeps['search']): Promise<{ at: LngLat; label: string } | null> {
  const place = placeOf(stop);
  for (const q of stopQueries(stop)) {
    try {
      const hits = await search(q);
      const hit = place ? hits.find((h) => hitInState(h.label, place.state)) : hits[0];
      if (hit) return { at: hit.lngLat, label: place ? placeName(place) : hit.label };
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
