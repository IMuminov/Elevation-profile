// When the Map page opens during a live load, put that load's route on the map — unless the user made the route.
import type { Store } from '../state/store';
import type { Load } from './api';
import { isLive } from './live';

export interface AutoRouteDeps {
  store: Store;
  /** The loads the bot saved (logged-out or unreachable: empty). */
  loads(): Promise<Load[]>;
  now(): number;
  /** Geocode and set the route without leaving the Map page; true when it was set. */
  open(load: Load): Promise<boolean>;
  /** App start (first open or reload): the restored last route is replaced too, as long as nothing changes meanwhile. */
  startup?: boolean;
}

/** Returns the load whose route was opened, or null when nothing changed. */
export async function autoLoadLiveRoute(deps: AutoRouteDeps): Promise<Load | null> {
  const first = deps.store.get();
  // a route the user made (or restored, unless the app is just starting) is never replaced
  const stops = (s: typeof first): string => s.waypoints.map((w) => w.lngLat.join(',')).join(';');
  const userRoute = (s: typeof first): boolean => s.routeSource.kind === 'user' && s.waypoints.length >= 2
    && !(deps.startup && stops(s) === stops(first));
  if (userRoute(first)) return null;
  const now = deps.now();
  const live = (await deps.loads()).filter((l) => isLive(l, now)).at(0);
  if (!live) return null;
  // things may have changed while the loads were fetched
  const s = deps.store.get();
  if (userRoute(s)) return null;
  if (s.routeSource.kind === 'load' && s.routeSource.loadId === live.id && s.waypoints.length >= 2) return null;
  return (await deps.open(live)) ? live : null;
}
