// The traffic ETA for the live load on the Today card: where the truck is (GPS), where the delivery is (the map's route
// when it is this load, else the delivery address looked up once), and the truck's weight; asked through the clock.
import type { Load } from '../loads/api';
import { loadAuth } from '../loads/auth';
import { loadGrossLb } from '../loads/fuelRecord';
import { locate } from '../loads/openRoute';
import type { Place } from '../geocode/photon';
import type { Store } from '../state/store';
import type { LngLat } from '../types';
import { fetchTrafficEta, type TrafficEta } from './etaApi';
import { createTrafficEtaClock } from './trafficEta';

const KG_PER_LB = 0.45359237;

export interface LiveEta {
  /** Called with every counter tick while a load is live: asks the bot when due (every 10 minutes). */
  tick(load: Load): void;
  current(loadId: string): TrafficEta | null;
}

export function createLiveEta(deps: { store: Store; search(q: string): Promise<Place[]>; now(): number }): LiveEta {
  const clock = createTrafficEtaClock({
    ask: (from, to, weightKg) => {
      const auth = loadAuth();
      return auth ? fetchTrafficEta(auth, from, to, weightKg, undefined, deps.now) : Promise.reject(new Error('Not logged in'));
    },
    now: deps.now,
  });
  // the delivery's place, looked up once per load (null: not found; a promise: being looked up)
  const places = new Map<string, LngLat | null | Promise<void>>();
  const destination = (load: Load): LngLat | null => {
    const s = deps.store.get();
    if (s.routeSource.kind === 'load' && s.routeSource.loadId === load.id && s.slots.end) return s.slots.end.lngLat;
    const p = places.get(load.id);
    if (p === undefined) {
      places.set(load.id, locate(load.delivery, deps.search).then((r) => { places.set(load.id, r?.at ?? null); }, () => { places.delete(load.id); }));
      return null;
    }
    return p instanceof Promise ? null : p;
  };
  return {
    tick(load) {
      if (!loadAuth()) return;
      clock.update({ loadId: load.id, from: deps.store.get().position?.lngLat ?? null, to: destination(load), weightKg: loadGrossLb(load).lb * KG_PER_LB });
    },
    current: (id) => clock.current(id),
  };
}
