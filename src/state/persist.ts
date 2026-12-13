import { LAST_ROUTE_KEY, REVERSE_GEOCODE_INTERVAL_MS, URL_UPDATE_DEBOUNCE_MS } from '../config';
import { formatCoords, reverseGeocode } from '../geocode/photon';
import { tabFromUrl, tripFromUrl, urlForTab, urlForTrip } from '../nav/tabs';
import type { LngLat } from '../types';
import { debounce } from '../util/debounce';
import { decodeRouteState, encodeRouteState, MAX_URL_WAYPOINTS } from '../util/urlState';
import type { Store, WaypointSlots } from './store';
import { commitSlots, makeWaypoint } from './waypoints';

function loadLastRoute(): LngLat[] | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LAST_ROUTE_KEY) ?? 'null');
    if (!Array.isArray(raw)) return null;
    const q = `r=${raw.map((c: unknown) => (Array.isArray(c) ? c.join(',') : '')).join(';')}`;
    return decodeRouteState(q)?.waypoints ?? null;
  } catch {
    return null;
  }
}

export function currentShareUrl(store: Store): string {
  const s = store.get();
  const url = new URL(location.href);
  url.search =
    s.waypoints.length >= 2 && s.routes[0]?.provider !== 'gpx'
      ? encodeRouteState({
          waypoints: s.waypoints.map((w) => w.lngLat),
          provider: s.routingProvider,
          units: s.units,
        })
      : '';
  return url.toString();
}

/** Restore route from the URL (wins) or last-route storage, then keep both in sync with the store. */
export function startPersistence(store: Store): void {
  const fromUrl = decodeRouteState(location.search);
  const coords = fromUrl?.waypoints ?? loadLastRoute();
  if (fromUrl) {
    store.set({
      ...(fromUrl.provider ? { routingProvider: fromUrl.provider } : {}),
      ...(fromUrl.units ? { units: fromUrl.units } : {}),
    });
  }
  if (coords) {
    const wps = coords.slice(0, MAX_URL_WAYPOINTS).map((c) => makeWaypoint(c, formatCoords(c)));
    const slots: WaypointSlots = { start: wps[0]!, via: wps.slice(1, -1), end: wps[wps.length - 1]! };
    commitSlots(store, slots);
    void labelSequentially(
      store,
      wps.map((w) => w.id),
    );
  }

  const sync = debounce(() => {
    const s = store.get();
    const isGpx = s.routes[0]?.provider === 'gpx';
    if (s.waypoints.length >= 2 && !isGpx) {
      localStorage.setItem(LAST_ROUTE_KEY, JSON.stringify(s.waypoints.map((w) => w.lngLat)));
    } else if (s.waypoints.length < 2) {
      localStorage.removeItem(LAST_ROUTE_KEY);
    }
    // the address also says which page is showing (src/nav/tabs.ts): keep that part
    // …and a trip opened on Weeks (`trip=`); the history entry's state is kept (a pushed screen's depth lives there)
    const trip = tripFromUrl(location.href);
    const next = trip ? urlForTrip(trip, currentShareUrl(store)) : urlForTab(tabFromUrl(location.href), currentShareUrl(store));
    if (new URL(next, location.href).href !== location.href) {
      history.replaceState(history.state, '', next);
      window.dispatchEvent(new Event('ep:url'));
    }
  }, URL_UPDATE_DEBOUNCE_MS);
  store.subscribe(['waypoints', 'routingProvider', 'units', 'routes'], sync);
}

/** Replace "lat, lng" placeholder labels with reverse-geocoded names, ≤ 1 request per interval. */
async function labelSequentially(store: Store, ids: string[]): Promise<void> {
  for (const id of ids) {
    const find = () => {
      const { start, via, end } = store.get().slots;
      return [start, ...via, end].find((w) => w?.id === id) ?? null;
    };
    const wp = find();
    if (!wp) continue;
    try {
      const label = await reverseGeocode(wp.lngLat);
      const cur = find();
      if (cur && cur.label === wp.label) {
        const { start, via, end } = store.get().slots;
        const upd = (w: typeof start) => (w?.id === id ? { ...w, label } : w);
        commitSlots(store, { start: upd(start), via: via.map(upd), end: upd(end) });
      }
    } catch {
      /* keep coordinate label */
    }
    await new Promise((r) => setTimeout(r, REVERSE_GEOCODE_INTERVAL_MS));
  }
}
