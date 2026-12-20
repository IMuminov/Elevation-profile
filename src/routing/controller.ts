import { MAX_ROUTE_CANDIDATES, ROUTE_REQUEST_DEBOUNCE_MS, TOLL_AVOID_MIN_M } from '../config';
import type { Store } from '../state/store';
import type { Route } from '../types';
import { announce } from '../ui/announce';
import { formatDistance, formatDuration } from '../util/units';
import { toast } from '../ui/toast';
import { debounce } from '../util/debounce';
import { isGpxHeld } from './gpxGuard';
import { getRouter } from './index';
import { RoutingError, type RoutingProvider } from './types';

const PUBLIC_MIN_INTERVAL_MS = 1100;

export type AvoidStatus = 'idle' | 'loading' | 'added' | 'same' | 'none' | 'error';

/** Same road, give or take: the provider returned the route we already have. */
export const sameRoute = (a: Route, b: Route): boolean =>
  Math.abs(a.distance - b.distance) <= a.distance * 0.003 &&
  Math.abs(a.duration - b.duration) <= a.duration * 0.01;

export interface RoutingControllerOptions {
  /** progress of the extra toll-avoiding request for long trips */
  onAvoid?: (status: AvoidStatus) => void;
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
  let ctl: AbortController | null = null;
  let lastPublicRequestAt = 0;
  let seq = 0;

  // Identity of a routing request: same stops, provider, key and vehicle → same answer.
  const keyOf = (s: ReturnType<Store['get']>) =>
    JSON.stringify([
      s.waypoints.map((w) => w.lngLat),
      s.routingProvider,
      s.routingProvider === 'ors-hgv' ? s.orsApiKey : null,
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
    try {
      const router = getRouter(s);
      if (!(await politeWait(router, c.signal))) return;
      const routes = await router.route(
        s.waypoints.map((w) => w.lngLat),
        { alternatives: true, signal: c.signal },
      );
      if (mine !== seq) return;
      if (routes.length === 0) throw new RoutingError('NO_ROUTE', 'No route found');
      inflightKey = null;
      doneKey = key;
      store.set({ routes, activeRouteIndex: 0, routeStatus: 'ready' });
      const r0 = routes[0]!;
      const u = store.get().units;
      announce(`Route found: ${formatDistance(r0.distance, u)}, ${formatDuration(r0.duration)}`);
      // long two-stop trips with tolls also get a toll-avoiding candidate, after the first routes are on screen
      if (
        s.waypoints.length === 2 &&
        r0.distance >= TOLL_AVOID_MIN_M &&
        routes.some((r) => r.tollRuns?.length)
      ) {
        void addAvoidCandidate(
          router,
          s.waypoints.map((w) => w.lngLat),
          c,
          mine,
        );
      }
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
