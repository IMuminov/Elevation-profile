// Wires the fuel job to the real app: the geocoder, the user's router, the elevation profile and the truck simulator.
// The heavy modules are imported when the first estimate runs, so Today and Money themselves stay light.
import { forecastCandidate } from '../history/departure';
import { sharedDepartureDb } from '../history/departureStore';
import { historyScope } from '../history/scope';
import { hashOf } from '../truck/simulation/simulationCache';
import { currentDieselPrice } from '../fuel/currentPrice';
import { LOADS_UI } from '../config';
import type { Store } from '../state/store';
import { sharedSettings } from '../truck/state/sharedSettings';
import type { Load } from './api';
import { createFuelJob, type FuelJob, type FuelState } from './fuelJob';
import { sharedFillups } from '../fuel/fillupStore';
import { planningFuel } from '../fuel/measuredMpg';
import { recalledRunMph } from '../fuel/runSpeed';
import { TRUCK } from '../truck/config';
import { idleTempFactor } from '../truck/physics/idle';
import { monthSurfaceTempC } from '../truck/physics/atmosphere';
import type { FuelRecord } from './fuelRecord';
import { priceRecord } from './fuelPrice';
import { loadAuth } from './auth';
import { postFuel } from './api';
import { BotFuelStore } from './botFuelStore';
import { LocalFuelStore } from './fuelStore';
import type { FuelLookup } from './weeks';

/** What the load rows (Money, Today) need: the saved estimates, each load's status, and the two buttons. */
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
  /** The saved estimate of a load (for Trips → Fill-ups). */
  record(id: string): import('./fuelRecord').FuelRecord | null;
}

export function createFuelService(appStore: Store): FuelView & { job: FuelJob } {
  const store = new BotFuelStore(
    new LocalFuelStore(typeof localStorage === 'undefined' ? null : localStorage),
    { auth: loadAuth, send: (auth, id, record, replace) => postFuel(auth, id, record, replace) },
  );
  const settings = sharedSettings();
  const fillups = sharedFillups();
  let loads = new Map<string, Load>();
  // every cost is gallons × the fill-up price before that load's delivery, worked out when read (never saved)
  const priced = (r: FuelRecord, list: ReturnType<typeof fillups.all>, now: number): FuelRecord => priceRecord(r, loads.get(r.loadId), list, now);
  const pricedAll = (): Map<string, FuelRecord> => {
    const list = fillups.all();
    const now = Date.now();
    return new Map([...store.all()].map(([id, r]) => [id, priced(r, list, now)]));
  };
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
    simulate: async (route, profile, cruiseMph, weightLb, loadId) => {
      const scope = historyScope();
      const [{ SimulationClient }, { createRouteWorker }, { terrainFromProfile }, { resolveSharedProfile }, { defaultDrivetrain }] = await Promise.all([
        import('../truck/worker/simulationClient'), import('../truck/worker/createWorker'), import('../truck/live/liveController'),
        import('../truck/state/resolveProfile'), import('../truck/physics/transmissionModel'),
      ]);
      const [{ lbToKg }, { monthSeaLevelTempC }] = await Promise.all([import('../truck/physics/units'), import('../truck/physics/atmosphere')]);
      client ??= new SimulationClient(createRouteWorker);
      const resolved = resolveSharedProfile();
      const sims = await client.run({
        terrain: terrainFromProfile(profile), profile: resolved.effective,
        drivetrain: defaultDrivetrain(), base: { massKg: lbToKg(weightLb), seaLevelTempC: monthSeaLevelTempC(new Date()) }, speedsMph: [cruiseMph],
      });
      const sim = sims?.[0];
      if (!sim) return null;
      if (scope && scope === historyScope()) {
        const routeSignature = hashOf([route.coordinates, profile.points]);
        const candidate = forecastCandidate({ id: hashOf([routeSignature, resolved.signature, weightLb, cruiseMph, monthSeaLevelTempC(new Date())]),
          tripId: loadId, scope, routeSignature, modelSignature: resolved.signature, now: Date.now(),
          pricePerGal: currentDieselPrice()?.pricePerGal ?? null, sim, simulationMode: appStore.get().liveMode === 'sim' });
        if (candidate) void sharedDepartureDb().then((db) => db.putCandidate(candidate)).catch(() => undefined);
      }
      return {
        speedMph: cruiseMph, fuelGal: sim.totals.fuelGal, distanceM: sim.totals.distanceM,
        reducedFidelity: sim.coverage.reducedFidelity, terrainUsableFraction: sim.coverage.terrainUsableFraction,
      };
    },
    now: Date.now,
    planning: () => {
      // idle priced at this month's rate (heater / A/C), driving time at the truck's own running speed (model audit M5, M10)
      const idleGalPerH = TRUCK.priors.idleFuelGalPerH * idleTempFactor(monthSurfaceTempC(new Date()));
      const p = planningFuel(fillups.all(), idleGalPerH, recalledRunMph(typeof localStorage === 'undefined' ? null : localStorage));
      return { deadheadMpg: p.mpg, idleGalPerMile: p.idleGalPerMile };
    },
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
    lookup: pricedAll,
    lookupRecords: pricedAll,
    state: (id) => job.state(id),
    hydrate: (remote) => store.hydrate(remote),
    setLoads: (l) => { loads = new Map(l.map((x) => [x.id, x])); job.setLoads(l); },
    retry: (id) => job.retry(id),
    recalculate: (id) => job.recalculate(id),
    subscribe: (fn) => { const a = job.subscribe(fn); const b = fillups.subscribe(fn); return () => { a(); b(); }; },
    record: (id) => { const r = store.get(id); return r ? priced(r, fillups.all(), Date.now()) : null; },
  };
}
