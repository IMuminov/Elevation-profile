// Wires the fuel job to the real app: the geocoder, the user's router, the elevation profile and the truck simulator.
// The heavy modules are imported when the first estimate runs, so the Loads page itself stays light.
import { LOADS_UI } from '../config';
import type { Store } from '../state/store';
import { sharedSettings } from '../truck/state/sharedSettings';
import type { Load } from './api';
import { createFuelJob, type FuelJob, type FuelState } from './fuelJob';
import { loadAuth } from './auth';
import { postFuel } from './api';
import { BotFuelStore } from './botFuelStore';
import { LocalFuelStore } from './fuelStore';
import type { FuelLookup } from './weeks';

/** What the Loads page needs: the saved estimates, each load's status, and the two buttons. */
export interface FuelView {
  lookup(): FuelLookup;
  lookupRecords(): ReadonlyMap<string, import('./fuelRecord').FuelRecord>;
  state(id: string): FuelState;
  /** The bot's saved estimates (from GET /api/loads): they replace the local copy; call before `setLoads`. */
  hydrate(remote: Record<string, unknown> | undefined): void;
  setLoads(loads: readonly Load[]): void;
  retry(id: string): void;
  recalculate(id: string): void;
  subscribe(fn: () => void): () => void;
  /** The saved estimate of a load (for the Fuel page). */
  record(id: string): import('./fuelRecord').FuelRecord | null;
}

export function createFuelService(appStore: Store): FuelView & { job: FuelJob } {
  const store = new BotFuelStore(
    new LocalFuelStore(typeof localStorage === 'undefined' ? null : localStorage),
    { auth: loadAuth, send: (auth, id, record, replace) => postFuel(auth, id, record, replace) },
  );
  const settings = sharedSettings();
  let client: import('../truck/worker/simulationClient').SimulationClient | null = null; // its own: run() cancels the previous run

  const job = createFuelJob({
    store,
    settings,
    search: async (q) => (await (await import('../geocode/photon')).searchPlaces(q))[0]?.lngLat ?? null,
    route: async (from, to) => {
      const { getRouter } = await import('../routing');
      return (await getRouter(appStore.get()).route([from, to], { alternatives: false }))[0] ?? null;
    },
    profile: async (route) => (await import('../profile/buildProfile')).buildProfile(route),
    simulate: async (_route, profile, cruiseMph) => {
      const [{ SimulationClient }, { createRouteWorker }, { terrainFromProfile }, { profileFromSettings }, { defaultDrivetrain }] = await Promise.all([
        import('../truck/worker/simulationClient'), import('../truck/worker/createWorker'), import('../truck/live/liveController'),
        import('../truck/state/truckSettings'), import('../truck/physics/transmissionModel'),
      ]);
      client ??= new SimulationClient(createRouteWorker);
      const sims = await client.run({
        terrain: terrainFromProfile(profile), profile: profileFromSettings(settings.get()).profile,
        drivetrain: defaultDrivetrain(), base: {}, speedsMph: [cruiseMph],
      });
      const sim = sims?.[0];
      if (!sim) return null;
      return {
        speedMph: cruiseMph, fuelGal: sim.totals.fuelGal, distanceM: sim.totals.distanceM,
        reducedFidelity: sim.coverage.reducedFidelity, terrainUsableFraction: sim.coverage.terrainUsableFraction,
      };
    },
    now: Date.now,
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => window.clearTimeout(id),
    isVisible: () => document.visibilityState === 'visible',
    onVisibility: (fn) => { document.addEventListener('visibilitychange', fn); return () => document.removeEventListener('visibilitychange', fn); },
    retries: LOADS_UI.fuelRetries,
    backoffMs: LOADS_UI.fuelBackoffMs,
    gapMs: LOADS_UI.fuelGapMs,
  });

  return {
    job,
    lookup: () => store.all(),
    lookupRecords: () => store.all(),
    state: (id) => job.state(id),
    hydrate: (remote) => store.hydrate(remote),
    setLoads: (l) => job.setLoads(l),
    retry: (id) => job.retry(id),
    recalculate: (id) => job.recalculate(id),
    subscribe: (fn) => job.subscribe(fn),
    record: (id) => store.get(id),
  };
}
