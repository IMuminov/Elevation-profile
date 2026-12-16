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
import { sharedSettings } from '../truck/state/sharedSettings';
import { createTrafficEtaClock, destinationText } from './trafficEta';

const KG_PER_LB = 0.45359237;

export interface LiveEta {
  /** Called with every counter tick while a load is live: asks the bot when due (every 10 minutes). */
  tick(load: Load): void;
  /** The answer while fresh, with where it is to in words. */
  current(loadId: string): { eta: TrafficEta; to: string } | null;
}

type Dest = { at: LngLat; text: string };

export function createLiveEta(deps: { store: Store; search(q: string): Promise<Place[]>; now(): number }): LiveEta {
  const clock = createTrafficEtaClock({
    ask: (from, to, weightKg, maxMph) => {
      const auth = loadAuth();
      return auth ? fetchTrafficEta(auth, from, to, weightKg, maxMph, undefined, deps.now) : Promise.reject(new Error('Not logged in'));
    },
    now: deps.now,
  });
  // the delivery's place, looked up once per load (null: not found; a promise: being looked up)
  const places = new Map<string, Dest | null | Promise<void>>();
  // the end point last asked about, per load: shown with the answer
  const askedTo = new Map<string, string>();
  const destination = (load: Load): Dest | null => {
    const s = deps.store.get();
    if (s.routeSource.kind === 'load' && s.routeSource.loadId === load.id && s.slots.end) return { at: s.slots.end.lngLat, text: destinationText(s.slots.end.label, 'map') };
    const p = places.get(load.id);
    if (p === undefined) {
      places.set(load.id, locate(load.delivery, deps.search).then((r) => { places.set(load.id, r ? { at: r.at, text: destinationText(r.label, r.found) } : null); }, () => { places.delete(load.id); }));
      return null;
    }
    return p instanceof Promise ? null : p;
  };
  return {
    tick(load) {
      if (!loadAuth()) return;
      const to = destination(load);
      if (to) askedTo.set(load.id, to.text);
      const cruise = sharedSettings().get().cruiseMph;
      clock.update({ loadId: load.id, from: deps.store.get().position?.lngLat ?? null, to: to?.at ?? null, weightKg: loadGrossLb(load).lb * KG_PER_LB, maxMph: Number.isFinite(cruise) ? cruise : null });
    },
    current: (id) => { const eta = clock.current(id); return eta ? { eta, to: askedTo.get(id) ?? '' } : null; },
  };
}
