// "Show route on map": geocode a load's two stops, fill the map's waypoints and go to the Map page.
import type { Place } from '../geocode/photon';
import type { Store } from '../state/store';
import { commitSlots, makeWaypoint } from '../state/waypoints';
import type { LngLat } from '../types';
import type { Load, Stop } from './api';
import { placeName, placeOf } from './summary';

export interface OpenRouteDeps {
  store: Store;
  search(q: string): Promise<Place[]>;
  showMap(): void;
  toast(message: string): void;
}

/** The queries to try for one stop, best first: the full address, then the ZIP centre. */
export function stopQueries(stop: Stop | null): string[] {
  const out: string[] = [];
  if (stop?.address) out.push(stop.address.replace(/\s+/g, ' ').trim());
  const zip = stop?.zip ?? placeOf(stop)?.zip;
  if (zip) out.push(zip);
  return out;
}

async function locate(stop: Stop | null, search: OpenRouteDeps['search']): Promise<{ at: LngLat; label: string } | null> {
  for (const q of stopQueries(stop)) {
    try {
      const hit = (await search(q))[0];
      if (hit) return { at: hit.lngLat, label: placeName(placeOf(stop)) !== 'Not in the message' ? placeName(placeOf(stop)) : hit.label };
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
