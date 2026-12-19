// Wires the fuel job to the real app: the geocoder, the user's router, the elevation profile and the truck simulator.
// The heavy modules are imported when the first estimate runs, so Today and Money themselves stay light.
import { forecastId } from '../history/identity';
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
import { budget } from '../history/budget';
import { currentHistory, observeHistory, scenarioFor } from '../history/context';
import { corridorCells } from '../history/derive';
import { sharedCalibStore } from '../trip/calibStore';
import { resolveSharedProfile } from '../truck/state/resolveProfile';
import { M_PER_MILE } from '../truck/physics/units';
import type { FuelRecord } from './fuelRecord';
import { priceRecord } from './fuelPrice';
import { stopInstant } from './time';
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
  const priced = (r: FuelRecord, list: ReturnType<typeof fillups.all>, now: number): FuelRecord =>
    priceRecord(r, loads.get(r.loadId), list, now);
  const pricedAll = (): Map<string, FuelRecord> => {
    const list = fillups.all();
    const now = Date.now();
    return new Map([...store.all()].map(([id, r]) => [id, priced(r, list, now)]));
  };
  let client: import('../truck/worker/simulationClient').SimulationClient | null = null; // its own: run() cancels the previous run

  // Reuse successful lookups during history, calibration and profile refreshes.
  // Keep addresses local to this session and discard them on an account switch.
  const locations = new Map<string, import('../types').LngLat>();
  let owner = historyScope();
  const job = createFuelJob({
    store,
    settings,
    search: async (q, state) => {
      const scope = historyScope();
      if (owner !== scope) {
        locations.clear();
        owner = scope;
      }
      const key = `${q}|${state ?? ''}`;
      const cached = locations.get(key);
      if (cached) return cached;
      const [{ searchPlaces }, { hitInState }] = await Promise.all([import('../geocode/photon'), import('./openRoute')]);
      const hits = await searchPlaces(q);
      const found = (state ? hits.find((h) => hitInState(h.label, state)) : hits[0])?.lngLat ?? null;
      if (found && scope === historyScope()) {
        if (locations.size >= 128) locations.delete(locations.keys().next().value!);
        locations.set(key, found);
      }
      return found;
    },
    route: async (from, to) => {
      const { getRouter } = await import('../routing');
      return (await getRouter(appStore.get()).route([from, to], { alternatives: false }))[0] ?? null;
    },
    profile: async (route) =>
      (await import('../profile/buildProfile')).buildProfile(route, { smoothing: appStore.get().smoothing }),
    simulate: async (route, profile, cruiseMph, weightLb, loadId) => {
      const scope = historyScope();
      const [{ SimulationClient }, { createRouteWorker }, { terrainFromProfile }, { defaultDrivetrain }] =
        await Promise.all([
          import('../truck/worker/simulationClient'),
          import('../truck/worker/createWorker'),
          import('../truck/live/liveController'),
          import('../truck/physics/transmissionModel'),
        ]);
      const [{ lbToKg }, { monthSeaLevelTempC }, { loadRouteWeather }, { fetchJson }, { restsOn }, { spansKey }] = await Promise.all([
        import('../truck/physics/units'),
        import('../truck/physics/atmosphere'),
        import('./loadWeather'),
        import('../util/http'),
        import('../weather/sharedRouteWeather'),
        import('../weather/routeAir'),
      ]);
      client ??= new SimulationClient(createRouteWorker);
      const resolved = resolveSharedProfile();
      const now = Date.now();
      const load = loads.get(loadId);
      // the weather forecast along the load's route, leaving at the pickup time (still air when none is reached)
      const weather = await loadRouteWeather(route, profile, load ? stopInstant(load.pickup, 'start') : null, { fetchJ: fetchJson, now, rests: restsOn() });
      const before = inputs();
      const scenario = scenarioFor(route.coordinates, lbToKg(weightLb), cruiseMph, now);
      const costs = budget(fillups.all(), now, scenario);
      const speedsMph = [...new Set([cruiseMph, scenario.speed])];
      const sims = await client.run({
        terrain: terrainFromProfile(profile),
        profile: resolved.effective,
        drivetrain: defaultDrivetrain(),
        base: { massKg: lbToKg(weightLb), seaLevelTempC: monthSeaLevelTempC(new Date()), ...(weather ? { weather } : {}) },
        speedsMph,
      });
      const generic = sims?.[0],
        personal = sims?.[1] ?? generic;
      if (
        before !== inputs() ||
        !generic ||
        !personal ||
        generic.status !== 'complete' ||
        personal.status !== 'complete' ||
        resolved.signature !== resolveSharedProfile().signature ||
        settings.get().cruiseMph !== cruiseMph ||
        scope !== historyScope() ||
        hashOf([load]) !== hashOf([loads.get(loadId)])
      )
        return null;
      const sim = scenario.promoted ? personal : generic;
      if (scope && load) {
        const routeSignature = hashOf([route.coordinates, profile.points]);
        const deadhead = load.miles.deadhead;
        const paired = {
          personal: { distanceM: personal.distance, timeS: personal.timeS, fuelGal: personal.fuelGal },
          genericIdlePerM: costs.generic,
          personalIdlePerM: costs.personal,
          deadheadGal: deadhead === null ? null : deadhead / costs.deadheadMpg,
          deadheadM: deadhead === null ? null : deadhead * M_PER_MILE,
          lanes: corridorCells(route.coordinates),
          evidenceTrips: scenario.behavior.source === 'default' ? 0 : scenario.behavior.tripCount,
          stopS:
            scenario.behavior.stoppedSPerM == null
              ? null
              : scenario.behavior.stoppedSPerM * sim.totals.distanceM,
          promoted: scenario.promoted,
        };
        const version = load.pickedUpAt || load.deliveredAt ? 'late' : 'planned';
        const candidate = forecastCandidate({
          id: hashOf([
            routeSignature,
            resolved.signature,
            weightLb,
            cruiseMph,
            scenario.speed,
            costs.generic,
            costs.personal,
            paired.deadheadGal,
            paired.evidenceTrips,
            paired.promoted,
            version,
            monthSeaLevelTempC(new Date()),
            weather ? spansKey(weather.spans) : '',
          ]),
          tripId: loadId,
          scope,
          routeSignature,
          modelSignature: resolved.signature,
          now: Date.now(),
          version,
          paired,
          pricePerGal: currentDieselPrice()?.pricePerGal ?? null,
          sim: generic,
          simulationMode: appStore.get().liveMode === 'sim',
        });
        if (candidate)
          await sharedDepartureDb()
            .then((db) => db.putCandidate(candidate))
            .catch(() => undefined);
      }
      return {
        forecastId: forecastId(
          route,
          profile,
          { ...resolved.effective, massKg: lbToKg(weightLb) },
          scenario,
          monthSeaLevelTempC(new Date(now)),
          costs.selected,
        ),
        speedMph: scenario.reference,
        idleGalPerMile: costs.idleGalPerMile,
        fuelGal: sim.totals.fuelGal,
        distanceM: sim.totals.distanceM,
        reducedFidelity: sim.coverage.reducedFidelity,
        terrainUsableFraction: sim.coverage.terrainUsableFraction,
        weather: weather !== null,
      };
    },
    now: Date.now,
    planning: () => budget(fillups.all(), Date.now()),
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (id) => window.clearTimeout(id),
    isVisible: () => document.visibilityState === 'visible',
    onVisibility: (fn) => {
      document.addEventListener('visibilitychange', fn);
      return () => document.removeEventListener('visibilitychange', fn);
    },
    retries: LOADS_UI.fuelRetries,
    backoffMs: LOADS_UI.fuelBackoffMs,
    gapMs: LOADS_UI.fuelGapMs,
  });

  const inputs = () => {
    const b = budget(fillups.all(), Date.now());
    const { trips, scores } = currentHistory();
    return hashOf([
      appStore.get().routingProvider,
      appStore.get().smoothing,
      historyScope(),
      trips.map((t) => t.sourceRevision),
      scores,
      settings.get().cruiseMph,
      resolveSharedProfile().signature,
      b.deadheadMpg,
      b.idleGalPerMile,
    ]);
  };
  let last = inputs();
  const refresh = () => {
    const next = inputs();
    if (last === next) return;
    last = next;
    for (const l of loads.values())
      if (!l.deliveredAt && !l.settlementId && (stopInstant(l.delivery, 'end') ?? Infinity) >= Date.now())
        job.recalculate(l.id);
  };
  const subscriptions = [
    appStore.subscribe(['routingProvider', 'smoothing'], refresh),
    settings.subscribe(refresh),
    sharedCalibStore().subscribe(refresh),
    fillups.subscribe(refresh),
    observeHistory(refresh),
  ];
  const dispose = job.dispose;
  job.dispose = () => {
    subscriptions.forEach((fn) => fn());
    dispose();
  };
  return {
    job,
    lookup: pricedAll,
    lookupRecords: pricedAll,
    state: (id) => job.state(id),
    hydrate: (remote) => store.hydrate(remote),
    setLoads: (l) => {
      loads = new Map(l.map((x) => [x.id, x]));
      job.setLoads(l);
    },
    retry: (id) => job.retry(id),
    recalculate: (id) => job.recalculate(id),
    subscribe: (fn) => {
      const a = job.subscribe(fn);
      const b = fillups.subscribe(fn);
      return () => {
        a();
        b();
      };
    },
    record: (id) => {
      const r = store.get(id);
      return r ? priced(r, fillups.all(), Date.now()) : null;
    },
  };
}
