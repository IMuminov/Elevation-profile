// The bundled Pilot / Flying J list (public/stops/), fetched once a route needs it, then kept for the session.
import { TRUCK_STOPS } from '../config';
import { fetchJson } from '../util/http';
import { parseStops, type TruckStop } from './truckStops';

export type StopsLoader = () => Promise<TruckStop[]>;

export function createStopsLoader(
  get: (url: string) => Promise<unknown> = (url) => fetchJson<unknown>(url, { timeoutMs: TRUCK_STOPS.fetchTimeoutMs }),
  url: string = TRUCK_STOPS.url,
): StopsLoader {
  let p: Promise<TruckStop[]> | null = null;
  return () => {
    p ??= get(new URL(url, document.baseURI).href).then(parseStops, (e: unknown) => {
      p = null; // try again with the next route
      throw e;
    });
    return p;
  };
}
