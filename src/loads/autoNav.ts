// After the live load's route is set at app start: wait for its elevation profile, so live navigation can begin.
import { AUTO_DRIVE, LOADS_UI } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';
import type { Store } from '../state/store';

export interface WaitDeps {
  store: Store;
  loadId: string;
  /** Injectable for tests. */
  sleep?(ms: number): Promise<void>;
  setTimeout?(fn: () => void, ms: number): unknown;
}

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

/**
 * True once the route and its profile are ready while the map still shows this load's route; false when routing or
 * the profile fails, the user picks another route, or it takes longer than LOADS_UI.autoNavTimeoutMs.
 */
export async function waitForLoadProfile(deps: WaitDeps): Promise<boolean> {
  const { store, loadId } = deps;
  // the routing controller waits (debounced) before it starts: let it begin, so an older profile is not taken
  await (deps.sleep ?? wait)(LOADS_UI.autoNavSettleMs);
  return new Promise<boolean>((resolve) => {
    let done = false;
    let unsub: () => void = () => undefined;
    const finish = (ok: boolean): void => {
      if (done) return;
      done = true;
      unsub();
      resolve(ok);
    };
    const check = (): void => {
      const s = store.get();
      if (s.routeSource.kind !== 'load' || s.routeSource.loadId !== loadId) return finish(false);
      if (s.routeStatus === 'error' || s.profileStatus === 'error') return finish(false);
      if (s.routeStatus === 'ready' && s.profileStatus === 'ready' && s.profile) finish(true);
    };
    unsub = store.subscribe(['routeSource', 'routeStatus', 'profileStatus', 'profile'], check);
    (deps.setTimeout ?? ((fn, ms) => window.setTimeout(fn, ms)))(() => finish(false), LOADS_UI.autoNavTimeoutMs);
    check();
  });
}

/**
 * Whether the app may start driving by itself on the live load's route. Near the pickup (within
 * AUTO_DRIVE.pickupRadiusM) the driver is still planning: weather, tolls and climb decide the route, so the app waits
 * for Start driving. With no position it waits too.
 */
export function mayAutoDrive(here: LngLat | null, pickup: LngLat | null, radiusM: number = AUTO_DRIVE.pickupRadiusM): boolean {
  if (!here || !pickup) return false;
  return haversine(here, pickup) > radiusM;
}
