// Automatic reroute while driving with GPS. When the tracker says the truck has left the route (a road the router did
// not pick, a detour), ask for a new route from where the truck is to the stops it has not reached yet. The old route
// and its elevation profile stay on screen and live tracking keeps running until the new route AND its profile are
// ready; then both go into the store in one change, so the elevation never blanks out and live mode never stops.
import type { Store } from '../state/store';
import type { ProfileController } from '../profile/controller';
import type { RoutingController } from '../routing/controller';
import type { RoutingProvider } from '../routing/types';
import { getRouter } from '../routing';
import { RoutingError } from '../routing/types';
import { buildProfile } from '../profile/buildProfile';
import { isGpxHeld } from '../routing/gpxGuard';
import { makeWaypoint } from '../state/waypoints';
import type { RouteProgress, Waypoint } from '../types';
import { announce } from '../ui/announce';
import { toast } from '../ui/toast';
import { formatDistance } from '../util/units';
import { onRoute, remainingStops, shouldAutoReroute, startHeading } from './reroute';

export interface AutoRerouteDeps {
  store: Store;
  routing: Pick<RoutingController, 'adopt'>;
  profiles: Pick<ProfileController, 'expect'>;
  router?: (s: ReturnType<Store['get']>) => RoutingProvider;
  build?: typeof buildProfile;
  now?: () => number;
  notify?: (msg: string, kind: 'info' | 'error') => void;
}

export interface AutoReroute {
  /** Reroute from the current position now (the "Re-route from here" button); no-op without a fix or a route. */
  now(): void;
}

export function startAutoReroute(deps: AutoRerouteDeps): AutoReroute {
  const { store, routing, profiles } = deps;
  const router = deps.router ?? getRouter;
  const build = deps.build ?? buildProfile;
  const now = deps.now ?? Date.now;
  const notify =
    deps.notify ??
    ((msg, kind) => {
      if (kind === 'error') toast(msg, { type: 'error' });
      announce(msg);
    });

  let ctl: AbortController | null = null;
  let lastAttemptAt: number | null = null;
  let failures = 0;
  /** the last on-route progress on the current profile: where the truck left it */
  let lastGood: RouteProgress | null = null;
  /** the waypoints this module set; any other change of waypoints is a new trip */
  let ours: Waypoint[] | null = null;

  const reset = () => {
    ctl?.abort();
    ctl = null;
    lastAttemptAt = null;
    failures = 0;
    if (store.get().rerouteStatus !== 'idle') store.set({ rerouteStatus: 'idle' });
  };

  async function attempt(manual: boolean): Promise<void> {
    const s = store.get();
    const fix = s.position;
    const old = s.profile;
    if (!fix || !old || s.waypoints.length < 2 || ctl) return;
    const c = (ctl = new AbortController());
    lastAttemptAt = now();
    store.set({ rerouteStatus: 'loading' });
    const passed = lastGood?.distanceAlong ?? 0;
    const here = makeWaypoint(fix.lngLat, 'My location');
    const ahead = remainingStops(old, s.waypoints, passed);
    const waypoints = [here, ...ahead];
    try {
      const provider = router(s);
      const routes = await provider.route(
        waypoints.map((w) => w.lngLat),
        { alternatives: false, signal: c.signal, startHeading: startHeading(fix, s.speedMps) },
      );
      const route = routes[0];
      if (!route) throw new RoutingError('NO_ROUTE', 'No route found from here');
      const profile = await build(route, { signal: c.signal, smoothing: store.get().smoothing });
      if (c.signal.aborted || ctl !== c) return;
      const cur = store.get();
      // the trip ended or the user changed the route meanwhile: drop the answer
      if (cur.waypoints !== s.waypoints || cur.profile !== old) return;
      ctl = null;
      failures = 0;
      ours = waypoints;
      lastGood = null;
      profiles.expect(route);
      const end = ahead[ahead.length - 1]!;
      store.set({
        slots: { start: here, via: ahead.slice(0, -1), end },
        waypoints,
        routes: [route],
        activeRouteIndex: 0,
        routeStatus: 'ready',
        profile,
        profileStatus: 'ready',
        profileProgress: 1,
        rerouteStatus: 'idle',
        // the first reroute of a trip keeps the planned route's length as the trip's
        tripPlannedM: cur.tripPlannedM ?? old.stats.totalDistance,
      });
      routing.adopt();
      notify(`New route: ${formatDistance(route.distance, cur.units)} to go`, 'info');
    } catch (err) {
      if (c.signal.aborted || ctl !== c) return;
      ctl = null;
      failures++;
      store.set({ rerouteStatus: 'failed' });
      console.warn('reroute failed', err);
      // say it once per streak (and every time it was asked for by hand); the old route stays usable
      if (manual || failures === 1) {
        const why = err instanceof RoutingError ? err.userMessage : 'check the connection';
        notify(`Could not find a new route (${why}). Keeping the old one.`, 'error');
      }
    }
  }

  store.subscribe(['progress', 'position'], (s) => {
    if (onRoute(s.progress)) {
      lastGood = s.progress;
      if (ctl || failures || s.rerouteStatus !== 'idle') reset();
      return;
    }
    const end = s.waypoints.at(-1)?.lngLat ?? null;
    if (isGpxHeld(s.waypoints)) return; // an imported GPX track is followed as it is
    const go = shouldAutoReroute({
      liveMode: s.liveMode,
      progress: s.progress,
      position: s.position,
      end,
      inFlight: ctl !== null,
      now: now(),
      lastAttemptAt,
      failures,
    });
    if (go) void attempt(false);
  });
  store.subscribe(['profile'], (s) => {
    if (!s.profile) lastGood = null;
  });
  store.subscribe(['waypoints'], (s) => {
    if (s.waypoints === ours) return;
    // a route the user or a load set: a new trip, nothing driven on it yet
    ours = null;
    lastGood = null;
    reset();
    if (s.tripPlannedM !== null) store.set({ tripPlannedM: null });
  });
  store.subscribe(['liveMode'], (s) => {
    if (s.liveMode === 'off') reset();
  });

  return {
    now: () => {
      if (ctl) return;
      void attempt(true);
    },
  };
}
