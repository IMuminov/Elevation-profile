import { CORRIDOR, MAX_ROUTE_CANDIDATES, ROUTE_REQUEST_DEBOUNCE_MS, TOLL_AVOID_MIN_M } from '../config';
import { haversine } from '../util/geo';
import { corridorHubs } from './corridors';
import type { Store } from '../state/store';
import type { Route } from '../types';
import { announce } from '../ui/announce';
import { formatDistance, formatDuration } from '../util/units';
import { toast } from '../ui/toast';
import { debounce } from '../util/debounce';
import { isGpxHeld } from './gpxGuard';
import { getRouter } from './index';
import { orsProvider } from './ors';
import { osrmProvider } from './osrm';
import { isLongTrip } from './longTrip';
import { RoutingError, type RoutingProvider } from './types';

const PUBLIC_MIN_INTERVAL_MS = 1100;
/** Truck-router failures worth falling back to car routing for (not a bad request or no route). */
const TRUCK_DOWN = new Set(['TIMEOUT', 'NETWORK', 'TRUCK_ROUTE']);

export type AvoidStatus = 'idle' | 'loading' | 'added' | 'same' | 'none' | 'error';
/** The search for other ways to go (through hub cities) when the router offered too few routes. */
export type MoreStatus = 'idle' | 'loading' | 'added' | 'none';

/** Same road, give or take: the provider returned the route we already have. */
export const sameRoute = (a: Route, b: Route): boolean =>
  Math.abs(a.distance - b.distance) <= a.distance * 0.003 &&
  Math.abs(a.duration - b.duration) <= a.duration * 0.01;

export interface RoutingControllerOptions {
  /** progress of the extra toll-avoiding request for long trips */
  onAvoid?: (status: AvoidStatus) => void;
  /** progress of the search for other ways to go */
  onMore?: (status: MoreStatus) => void;
}

export interface RoutingController {
  reroute(): void;
  /**
   * The waypoints and routes now in the store were set together by someone else (the automatic reroute while driving):
   * take them as this controller's own answer, so the waypoint change sends no second request.
   */
  adopt(): void;
}

export function startRoutingController(
  store: Store,
  opts: RoutingControllerOptions = {},
): RoutingController {
  const onAvoid = opts.onAvoid ?? (() => {});
  const onMore = opts.onMore ?? (() => {});
  let ctl: AbortController | null = null;
  let lastPublicRequestAt = 0;
  let seq = 0;

  // Identity of a routing request: same stops, provider, key and vehicle → same answer.
  const keyOf = (s: ReturnType<Store['get']>) =>
    JSON.stringify([
      s.waypoints.map((w) => w.lngLat),
      s.routingProvider,
      s.orsApiKey,
      s.vehicle,
    ]);
  let inflightKey: string | null = null;
  let doneKey: string | null = null;

  const run = async (force = false) => {
    const s = store.get();
    if (isGpxHeld(s.waypoints)) return;
    const key = keyOf(s);
    // the Route button after the automatic request (or a second tap) must not send a duplicate
    if (!force && (key === inflightKey || (key === doneKey && s.routeStatus === 'ready'))) return;
    ctl?.abort();
    inflightKey = null;
    if (s.waypoints.length < 2) {
      store.set({ routes: [], routeStatus: 'idle', activeRouteIndex: 0 });
      return;
    }
    inflightKey = key;
    const mine = ++seq;
    const c = (ctl = new AbortController());
    store.set({ routeStatus: 'loading', routes: [], activeRouteIndex: 0 });
    onAvoid('idle');
    onMore('idle');
    try {
      let router = getRouter(s);
      const stops = s.waypoints.map((w) => w.lngLat);
      // a trip too long for the public truck router goes to OpenRouteService in one request, when the owner has a key
      const longViaOrs = router.id === 'valhalla' && !!s.orsApiKey && isLongTrip(stops);
      if (longViaOrs) router = orsProvider(s.orsApiKey!, s.vehicle);
      if (!(await politeWait(router, c.signal))) return;
      /** One router's answer; the public truck router being down means a car route, clearly flagged. */
      const fetchRoutes = async (r: RoutingProvider, alternatives: boolean): Promise<{ routes: Route[]; fellBack: boolean }> => {
        try {
          return { routes: await r.route(stops, { alternatives, signal: c.signal }), fellBack: false };
        } catch (err) {
          if (!(r.id === 'valhalla' && err instanceof RoutingError && TRUCK_DOWN.has(err.code)) || c.signal.aborted) throw err;
          console.warn('truck router failed, falling back to car routing', err);
          return { routes: await osrmProvider.route(stops, { alternatives: true, signal: c.signal }), fellBack: true };
        }
      };
      let got: { routes: Route[]; fellBack: boolean };
      try {
        // ORS offers no alternatives past 100 km, so none are asked for on a long trip
        got = await fetchRoutes(router, !longViaOrs);
      } catch (err) {
        if (!longViaOrs || c.signal.aborted) throw err;
        // ORS did not answer (key, daily quota, network): the public truck router takes the trip leg by leg
        console.warn('OpenRouteService failed on a long trip, routing leg by leg', err);
        toast(err instanceof RoutingError ? `${err.userMessage}. Routing this long trip leg by leg instead.` : 'Routing this long trip leg by leg instead.', {
          type: 'info',
          timeoutMs: 7000,
        });
        router = getRouter(s);
        if (!(await politeWait(router, c.signal))) return;
        got = await fetchRoutes(router, true);
      }
      const { routes, fellBack } = got;
      if (mine !== seq) return;
      if (routes.length === 0) throw new RoutingError('NO_ROUTE', 'No route found');
      inflightKey = null;
      doneKey = key;
      store.set({ routes, activeRouteIndex: 0, routeStatus: 'ready' });
      if (fellBack)
        toast('Truck router unavailable — showing a car route. Check bridge heights and truck restrictions yourself.', {
          type: 'info',
          timeoutMs: 9000,
        });
      const r0 = routes[0]!;
      const u = store.get().units;
      announce(`Route found: ${formatDistance(r0.distance, u)}, ${formatDuration(r0.duration)}`);
      // after the first routes are on screen: other ways to go when the router offered too few, then, for long
      // two-stop trips with tolls, a toll-avoiding candidate
      const points = s.waypoints.map((w) => w.lngLat);
      const tolled = routes.some((r) => r.tollRuns?.length);
      void (async () => {
        if (s.waypoints.length === 2 && router.id === 'valhalla' && routes.length < CORRIDOR.minRoutes && haversine(points[0]!, points[1]!) >= CORRIDOR.minTripM) {
          await addCorridors(router, points, c, mine);
        }
        if (mine !== seq || c.signal.aborted) return;
        if (s.waypoints.length === 2 && r0.distance >= TOLL_AVOID_MIN_M && tolled) await addAvoidCandidate(router, points, c, mine);
      })();
    } catch (err) {
      if (mine !== seq || c.signal.aborted) return;
      inflightKey = null;
      doneKey = null;
      store.set({ routeStatus: 'error', routes: [] });
      if (err instanceof RoutingError) toast(err.userMessage, { type: 'error' });
      else toast('Routing failed — check your connection and try again', { type: 'error' });
      console.warn('routing failed', err);
    }
  };

  /** The public server allows about one request per second. Resolves false if the request was cancelled meanwhile. */
  async function politeWait(router: RoutingProvider, signal: AbortSignal): Promise<boolean> {
    if (router.id !== 'valhalla') return true;
    const wait = lastPublicRequestAt + PUBLIC_MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (signal.aborted) return false;
    lastPublicRequestAt = Date.now();
    return true;
  }

  /**
   * Other ways to go: routes through hub cities well away from every route found (src/routing/corridors.ts), one at a
   * time, until there are CORRIDOR.wantRoutes or CORRIDOR.maxTries hubs were tried. A route much slower than the fastest
   * is not offered. A failed hub is skipped; the routes on screen are never touched.
   */
  async function addCorridors(router: RoutingProvider, points: Route['coordinates'], c: AbortController, mine: number) {
    onMore('loading');
    const tried = new Set<string>();
    let added = 0;
    while (tried.size < CORRIDOR.maxTries) {
      const routes = store.get().routes;
      if (routes.length >= CORRIDOR.wantRoutes || routes.length >= MAX_ROUTE_CANDIDATES) break;
      const hub = corridorHubs(points[0]!, points[points.length - 1]!, routes.map((r) => r.coordinates)).find((x) => !tried.has(x.name));
      if (!hub) break;
      tried.add(hub.name);
      if (!(await politeWait(router, c.signal))) return;
      let found: Route[];
      try {
        found = await router.route(points, { alternatives: false, corridorVia: hub.at, signal: c.signal });
      } catch (err) {
        if (mine !== seq || c.signal.aborted) return;
        console.warn('route by way of', hub.name, 'failed', err);
        continue;
      }
      if (mine !== seq || c.signal.aborted) return;
      const now = store.get().routes;
      const fastest = Math.min(...now.map((r) => r.duration).filter((d) => d > 0));
      const fresh = found.filter((r) => !now.some((x) => sameRoute(x, r)) && !(r.duration > fastest * CORRIDOR.maxSlower));
      if (!fresh.length) continue;
      store.set({ routes: [...now, fresh[0]!] });
      added++;
    }
    if (mine === seq && !c.signal.aborted) onMore(added ? 'added' : 'none');
  }

  async function addAvoidCandidate(
    router: RoutingProvider,
    points: Route['coordinates'],
    c: AbortController,
    mine: number,
  ) {
    onAvoid('loading');
    try {
      if (!(await politeWait(router, c.signal))) return;
      const found = await router.route(points, { alternatives: false, avoidTolls: true, signal: c.signal });
      if (mine !== seq || c.signal.aborted) return;
      const routes = store.get().routes;
      const fresh = found.filter((r) => !routes.some((x) => sameRoute(x, r)));
      if (!found.length) return onAvoid('none');
      if (!fresh.length) return onAvoid('same');
      const room = MAX_ROUTE_CANDIDATES - routes.length;
      if (room <= 0) return onAvoid('same');
      store.set({ routes: [...routes, ...fresh.slice(0, room)] });
      onAvoid('added');
    } catch (err) {
      if (mine !== seq || c.signal.aborted) return;
      // the standard routes stay; only the comparison loses a candidate
      console.warn('toll-avoiding route failed', err);
      onAvoid(err instanceof RoutingError && err.code === 'NO_ROUTE' ? 'none' : 'error');
    }
  }

  // The first change after a quiet moment goes out at once (a load opened, a place picked, a stop removed); only a
  // burst of changes (a pin being dragged, a number being typed) waits for the last one. "At once" is the next turn of
  // the event loop, so whoever set the stops together with their route (`adopt`) can still say so.
  const later = debounce(() => void run(), ROUTE_REQUEST_DEBOUNCE_MS);
  const soon = debounce(() => void run(), 0);
  const debounced = {
    cancel: () => {
      later.cancel();
      soon.cancel();
    },
  };
  let lastChangeAt = -Infinity;
  store.subscribe(['waypoints', 'routingProvider', 'orsApiKey', 'vehicle'], () => {
    const now = Date.now();
    const quiet = now - lastChangeAt > ROUTE_REQUEST_DEBOUNCE_MS;
    lastChangeAt = now;
    debounced.cancel();
    if (quiet) soon();
    else later();
  });
  return {
    reroute: () => {
      debounced.cancel();
      // explicit retry after an error always goes out; otherwise an identical request is skipped
      void run(store.get().routeStatus === 'error');
    },
    adopt: () => {
      debounced.cancel();
      ctl?.abort();
      seq++;
      inflightKey = null;
      doneKey = keyOf(store.get());
    },
  };
}
