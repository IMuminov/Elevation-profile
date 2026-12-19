import { forecastId } from '../../history/identity';
import { observeHistory, scenarioFor } from '../../history/context';
import { hillForecasts, type HillForecast } from '../../history/hills';
import type { Store } from '../../state/store';
import type { Profile, Route } from '../../types';
import { TRUCK_OPT } from '../config';
import { terrainFromProfile } from '../live/liveController';
import { defaultDrivetrain } from '../physics/transmissionModel';
import { monthSeaLevelTempC } from '../physics/atmosphere';
import type { TruckProfile } from '../physics/profile';
import {
  SimulationCache, computeScenarios, flatTerrain, hashOf, speedRange, terrainImpact,
  type Scenario, type TerrainImpact,
} from '../simulation';
import type { RouteSimulation } from '../simulation/types';
import type { TruckSettings } from '../state/truckSettings';
import type { TruckTerrain } from '../terrain/types';
import type { SimulationClient } from '../worker/simulationClient';
import type { SimWeather } from '../simulation/weatherAir';

/** The route's weather as the forecast reads it (src/fuel/routeWeatherFeed.ts). */
export interface WeatherInput {
  get(): SimWeather | null;
  /** Changes when `get()` does. */
  key(): string;
  subscribe(fn: () => void): () => void;
}

/** What the weather does to the reference run: gallons against the same run in still air, and how much of it had weather. */
export interface WeatherImpact { fuelGal: number; fraction: number }

export type ForecastStatus = 'noRoute' | 'noProfile' | 'computing' | 'ready' | 'error';

export interface ForecastState {
  status: ForecastStatus;
  message: string | null;
  scenarios: Scenario[];
  /** Normal cruising speed scenario (the six main metrics use it). */
  reference: Scenario | null;
  /** The slider's scenario, null until its exact result exists (never a stale one). */
  selected: Scenario | null;
  selectedPending: boolean;
  impact: TerrainImpact | null;
  routeLengthM: number;
  hills?: readonly HillForecast[];
  scenario?: ReturnType<typeof scenarioFor>;
  forecastId?: string;
  /** Null when the forecast ran in still air (no route weather yet). */
  weather?: WeatherImpact | null;
  /** Changes when the weather the forecast ran with does ('' in still air). */
  weatherKey?: string;
}

const EMPTY: ForecastState = {
  status: 'noRoute', message: null, scenarios: [], reference: null, selected: null, selectedPending: false,
  impact: null, routeLengthM: 0,
};

/** Identify all geometry and inputs, not just endpoints. */
export function routeKey(r: Route): string {
  return hashOf([r.provider, r.distance, r.duration, r.coordinates, r.elevations]);
}

/** Invalidate for any terrain sample change, including missing-data coverage. */
export function elevationVersion(p: Profile): string {
  return hashOf([p.step, p.demZoom, p.missingFraction, p.points]);
}

export interface ForecastDeps {
  store: Store;
  settings: { get(): TruckSettings; subscribe(fn: (s: TruckSettings) => void): () => void };
  /** Current truck profile (derived from settings by the page). */
  getProfile(): TruckProfile;
  idlePerM?(scenario: ReturnType<typeof scenarioFor>): number;
  /** The route's weather (wind, temperature, wet road along it); absent: still air at the month's temperature. */
  weather?: WeatherInput;
  client: SimulationClient;
  cache?: SimulationCache;
  setTimer?: (fn: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
}

export interface Forecast {
  get(): ForecastState;
  subscribe(fn: (s: ForecastState) => void): () => void;
  /** Recompute (e.g. after the truck profile changed). */
  refresh(): void;
  dispose(): void;
}

/**
 * Keeps the speed scenarios for the active route current. Phase 1 computes the reference and cached speeds (and the
 * flat counterfactual); phase 2 computes the slider speed after a debounce. A newer change cancels older work and a
 * superseded result is never shown.
 */
export function createForecast(deps: ForecastDeps): Forecast {
  const { store, settings, client } = deps;
  const cache = deps.cache ?? new SimulationCache();
  const setT = deps.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms));
  const clrT = deps.clearTimer ?? ((id) => window.clearTimeout(id));
  const dt = defaultDrivetrain();
  const subs = new Set<(s: ForecastState) => void>();
  let state: ForecastState = EMPTY;
  let token = 0;
  let evidence: ForecastState['scenario'];
  let idleRate = 0;
  let timer: number | null = null;
  let terrainFor: { profile: Profile; terrain: TruckTerrain } | null = null;

  const emit = (next: ForecastState): void => {
    state = next;
    for (const fn of [...subs]) fn(state);
  };
  const terrainOf = (p: Profile): TruckTerrain => {
    if (terrainFor?.profile !== p) terrainFor = { profile: p, terrain: terrainFromProfile(p) };
    return terrainFor.terrain;
  };

  async function compute(my: number, withSelected: boolean): Promise<void> {
    const s = store.get();
    const route = s.routes[s.activeRouteIndex];
    const prof = s.profile;
    if (!route) return emit({ ...EMPTY, status: 'noRoute' });
    if (!prof || s.profileStatus !== 'ready') {
      return emit({ ...EMPTY, status: 'noProfile', message: s.profileStatus === 'error' ? 'The elevation profile could not be built.' : null });
    }
    const set = settings.get();
    const profile = deps.getProfile();
    const seaLevelTempC = monthSeaLevelTempC(new Date());
    const weather = deps.weather?.get() ?? undefined;
    const wxKey = weather ? deps.weather?.key() ?? '' : '';
    const terrain = terrainOf(prof);
    const range = speedRange(set.minSpeedMph, set.maxSpeedMph, TRUCK_OPT.stepMph);
    const inRange = (v: number): boolean => v >= set.minSpeedMph && v <= set.maxSpeedMph;
    const base = {
      routeId: routeKey(route), elevationVersion: elevationVersion(prof), profileHash: hashOf(profile),
      settings: hashOf({ w: profile.massKg, t: seaLevelTempC, wx: wxKey }),
    };
    const scenario = scenarioFor(route.coordinates,profile.massKg,set.cruiseMph);
    evidence = scenario;
    idleRate = deps.idlePerM?.(scenario) ?? 0;
    const speeds = [...new Set([set.cruiseMph, scenario.speed, ...TRUCK_OPT.cachedSpeedsMph.filter(inRange)])];
    const sel = range.includes(set.selectedMph) ? set.selectedMph : Math.round(set.selectedMph);
    const run = (t: TruckTerrain, still = false) => (mph: number[]) =>
      client.run({ terrain: t, profile, drivetrain: dt, base: still || !weather ? { seaLevelTempC } : { seaLevelTempC, weather }, speedsMph: mph });
    const length = terrain.distance[terrain.distance.length - 1] ?? 0;
    if (!withSelected) emit({ ...EMPTY, status: 'computing', routeLengthM: length });

    try {
      const main = await computeScenarios({ keyBase: base, speedsMph: speeds, cache, run: run(terrain) });
      if (my !== token || !main) return;
      const reference = main.find((x) => x.speedMph === scenario.reference) ?? null;
      let impact = state.impact;
      if (!withSelected || !impact) {
        const flat = await computeScenarios({
          keyBase: { ...base, routeId: `${base.routeId}#flat` }, speedsMph: [scenario.reference], cache, run: run(flatTerrain(terrain)),
        });
        if (my !== token || !flat) return;
        const f: RouteSimulation | undefined = flat[0]?.sim;
        impact = reference && f ? terrainImpact(reference.sim, f) : null;
      }
      // the same run in still air: what the weather adds (or saves)
      let wx: WeatherImpact | null = null;
      if (weather && reference?.complete) {
        const still = await computeScenarios({
          keyBase: { ...base, routeId: `${base.routeId}#still`, settings: hashOf({ w: profile.massKg, t: seaLevelTempC }) },
          speedsMph: [scenario.reference], cache, run: run(terrain, true),
        });
        if (my !== token) return;
        const s0 = still?.[0];
        if (s0?.complete) wx = { fuelGal: reference.sim.totals.fuelGal - s0.sim.totals.fuelGal, fraction: reference.sim.coverage.weatherFraction ?? 0 };
      }
      const have = main.find((x) => x.speedMph === sel) ?? null;
      emit({
        status: 'ready', message: null, scenarios: main, reference, selected: have,
        scenario, hills: reference ? reference.sim.hills ?? hillForecasts(terrain, reference.sim) : [], forecastId: forecastId(route,prof,profile,scenario,seaLevelTempC,idleRate),
        selectedPending: have === null, impact, routeLengthM: length, weather: wx, weatherKey: wxKey,
      });
      if (have === null) {
        timer = setT(() => { timer = null; void withExtra(my, sel, main, reference, impact, length); }, TRUCK_OPT.sliderDebounceMs);
      }
    } catch (e) {
      if (my === token) emit({ ...EMPTY, status: 'error', message: e instanceof Error ? e.message : 'Forecast failed' });
    }
  }

  async function withExtra(
    my: number, sel: number, main: Scenario[], reference: Scenario | null, impact: TerrainImpact | null, length: number,
  ): Promise<void> {
    if (my !== token) return;
    const s = store.get();
    const route = s.routes[s.activeRouteIndex];
    const prof = s.profile;
    if (!route || !prof) return;
    const profile = deps.getProfile();
    const seaLevelTempC = monthSeaLevelTempC(new Date());
    const weather = deps.weather?.get() ?? undefined;
    const base = {
      routeId: routeKey(route), elevationVersion: elevationVersion(prof), profileHash: hashOf(profile),
      settings: hashOf({ w: profile.massKg, t: seaLevelTempC, wx: weather ? deps.weather?.key() ?? '' : '' }),
    };
    const all = await computeScenarios({
      keyBase: base, speedsMph: [...main.map((x) => x.speedMph), sel], cache,
      run: (mph) => client.run({ terrain: terrainOf(prof), profile, drivetrain: dt, base: weather ? { seaLevelTempC, weather } : { seaLevelTempC }, speedsMph: mph }),
    });
    if (my !== token || !all) return;
    emit({
      status: 'ready', message: null, scenario: state.scenario, hills: state.hills, forecastId: state.forecastId, scenarios: all, reference: all.find((x) => x.speedMph === reference?.speedMph) ?? reference,
      selected: all.find((x) => x.speedMph === sel) ?? null, selectedPending: false, impact, routeLengthM: length, weather: state.weather ?? null, weatherKey: state.weatherKey ?? '',
    });
  }

  const schedule = (full: boolean): void => {
    token++;
    client.cancel();
    if (timer !== null) { clrT(timer); timer = null; }
    const my = token;
    void compute(my, !full);
  };

  const settingsKey = (s: TruckSettings): string => JSON.stringify([s.cruiseMph, s.minSpeedMph, s.maxSpeedMph, s.weightLb, s.typicalMpg, s.flatReference, s.flatMeasurement]);
  let lastSettingsKey = settingsKey(settings.get());
  let lastSelected = settings.get().selectedMph;

  const unsubHistory = observeHistory(() => {
    const s = store.get(), r = s.routes[s.activeRouteIndex];
    if (!r || !evidence) return;
    const next = scenarioFor(r.coordinates,deps.getProfile().massKg,settings.get().cruiseMph,evidence.behavior.cutoffTs);
    if (hashOf(next) !== hashOf(evidence) || (deps.idlePerM?.(next) ?? 0) !== idleRate) schedule(true);
  });
  const unsubStore = store.subscribe(['routes', 'activeRouteIndex', 'profile', 'profileStatus'], () => schedule(true));
  // new weather (a fresh forecast, a place passed): run again, keeping the last figures on screen until it is done
  const unsubWeather = deps.weather?.subscribe(() => schedule(state.status !== 'ready')) ?? (() => undefined);
  const unsubSettings = settings.subscribe((s) => {
    const key = settingsKey(s);
    if (key !== lastSettingsKey) { lastSettingsKey = key; lastSelected = s.selectedMph; schedule(true); return; }
    if (s.selectedMph !== lastSelected) {
      lastSelected = s.selectedMph;
      schedule(false); // only the slider moved: keep the cached scenarios, recompute the one exact speed
    }
  });
  schedule(true);

  return {
    get: () => state,
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    refresh: () => schedule(true),
    dispose: () => {
      token++;
      client.cancel();
      if (timer !== null) clrT(timer);
      unsubHistory();
      unsubStore();
      unsubWeather();
      unsubSettings();
      subs.clear();
    },
  };
}
