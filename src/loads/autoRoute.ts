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
}

/** Returns the load whose route was opened, or null when nothing changed. */
export async function autoLoadLiveRoute(deps: AutoRouteDeps): Promise<Load | null> {
  const first = deps.store.get();
  // a route the user made (or restored) is never replaced
  if (first.routeSource.kind === 'user' && first.waypoints.length >= 2) return null;
  const now = deps.now();
  const live = (await deps.loads()).filter((l) => isLive(l, now)).at(0);
  if (!live) return null;
  // things may have changed while the loads were fetched
  const s = deps.store.get();
  if (s.routeSource.kind === 'user' && s.waypoints.length >= 2) return null;
  if (s.routeSource.kind === 'load' && s.routeSource.loadId === live.id && s.waypoints.length >= 2) return null;
  return (await deps.open(live)) ? live : null;
}
