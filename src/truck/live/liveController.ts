import { TRUCK_LIVE } from '../config';
import { buildTruckTerrain, type TruckTerrain } from '../terrain';
import type { Profile } from '../../types';
import type { Store } from '../../state/store';
import type { TruckStore } from '../state/truckStore';
import type { TruckProfile } from '../physics/profile';
import { initialLiveState, updateLive, type LiveFilterState } from './livePrediction';

/** Fuel grade (fraction) at a route distance from the T02 terrain; null when unavailable (never treated as flat). */
export function fuelGradeAt(terrain: TruckTerrain, distanceM: number): number | null {
  const n = terrain.distance.length;
  if (n === 0 || !Number.isFinite(distanceM) || distanceM < 0) return null;
  const i = Math.min(n - 1, Math.round(distanceM / terrain.stepM));
  if (terrain.quality[i] === 'unavailable') return null;
  const g = terrain.fuelGrade[i]!;
  return Number.isFinite(g) ? g : null;
}

/** Elevation (m) at a route distance from the T02 terrain; NaN when unknown. */
export function elevationAt(terrain: TruckTerrain, distanceM: number): number {
  const n = terrain.distance.length;
  if (n === 0 || !Number.isFinite(distanceM)) return NaN;
  return terrain.elevation[Math.min(n - 1, Math.max(0, Math.round(distanceM / terrain.stepM)))] ?? NaN;
}

export interface LiveControllerDeps {
  store: Store;
  truck: TruckStore;
  now?: () => number;
  /** Injectable for tests. */
  buildTerrain?: (profile: Profile) => TruckTerrain;
  /** The route's weather at a place now (src/fuel/routeWeatherFeed.ts); absent or null: still air. */
  air?: (alongM: number, elevationM: number, profile: TruckProfile) => { rho: number; crrFactor: number; headMps: number; crossMps: number } | null;
  /** Page-visibility source (injectable); defaults to document. */
  visibility?: { addEventListener(t: 'visibilitychange', fn: () => void): void; removeEventListener(t: 'visibilitychange', fn: () => void): void; hidden(): boolean };
}

export function terrainFromProfile(profile: Profile): TruckTerrain {
  const pts = profile.points;
  return buildTruckTerrain({
    d: pts.map((p) => p.d),
    e: pts.map((p) => p.eRaw),
    lengthM: pts.length ? pts[pts.length - 1]!.d : 0,
  });
}

/**
 * Reads the position the existing GPS controller already wrote to the app store (no second watcher), throttles to
 * ~1 Hz, and only works while the Truck page is open or a trip is being tracked. Returns a stop function.
 */
export function startTruckLive(deps: LiveControllerDeps): () => void {
  const { store, truck } = deps;
  const now = deps.now ?? Date.now;
  const build = deps.buildTerrain ?? terrainFromProfile;
  let filter: LiveFilterState = initialLiveState();
  let lastRun = Number.NEGATIVE_INFINITY;
  let terrainFor: { profile: Profile; terrain: TruckTerrain } | null = null;
  let routeRef: unknown = store.get().routes[store.get().activeRouteIndex];

  const terrain = (profile: Profile): TruckTerrain => {
    if (terrainFor?.profile !== profile) terrainFor = { profile, terrain: build(profile) };
    return terrainFor.terrain;
  };

  const active = (): boolean => truck.get().pageActive || truck.get().tracking;

  const run = (force = false): void => {
    if (!active()) return;
    const t = now();
    if (!force && t - lastRun < TRUCK_LIVE.throttleMs) return;
    const s = store.get();
    const fix = s.position;
    if (!fix || s.liveMode === 'off') return;
    lastRun = t;
    const tr = truck.get();
    const grade = s.profile && s.progress ? fuelGradeAt(terrain(s.profile), s.progress.distanceAlong) : null;
    const air = deps.air && s.profile && s.progress && !s.progress.offRoute
      ? deps.air(s.progress.distanceAlong, elevationAt(terrain(s.profile), s.progress.distanceAlong), tr.profile) : null;
    const { state, result } = updateLive(
      filter,
      {
        timestampMs: fix.timestamp,
        nowMs: t,
        speedMps: s.speedMps ?? fix.speed,
        distanceAlongM: s.progress?.distanceAlong ?? null,
        accuracyM: fix.accuracy,
        offRoute: s.progress?.offRoute ?? false,
        gradeFraction: grade,
        air,
      },
      tr.profile,
    );
    filter = state;
    truck.set({ live: result });
    if (tr.tracking && result.reason !== 'duplicate' && result.reason !== 'outOfOrder') {
      truck.dispatchTrip({
        type: 'sample',
        tsMs: fix.timestamp,
        fuelGalPerH: result.accepted ? result.fuelGalPerH : null,
        speedMps: result.speedMps ?? 0,
        distanceAlongM: s.progress?.distanceAlong ?? null,
      });
    }
  };

  const unsubPos = store.subscribe(['position', 'progress', 'speedMps'], () => run());
  // A new route keeps the accumulated trip; only the distance baseline is re-established.
  const unsubRoute = store.subscribe(['routes', 'activeRouteIndex'], (s) => {
    const r = s.routes[s.activeRouteIndex];
    if (r === routeRef) return;
    routeRef = r;
    filter = initialLiveState();
    terrainFor = null;
    if (truck.get().tracking) truck.dispatchTrip({ type: 'reroute', tsMs: now(), routeKey: null });
  });
  const unsubTruck = truck.subscribe((ts) => {
    if (!ts.pageActive && !ts.tracking) filter = initialLiveState();
  });

  const vis = deps.visibility ?? documentVisibility();
  const onVisibility = (): void => {
    if (!truck.get().tracking) return;
    truck.dispatchTrip({ type: vis?.hidden() ? 'suspend' : 'resume', tsMs: now() });
    filter = initialLiveState();
  };
  vis?.addEventListener('visibilitychange', onVisibility);

  return () => {
    unsubPos();
    unsubRoute();
    unsubTruck();
    vis?.removeEventListener('visibilitychange', onVisibility);
  };
}

function documentVisibility(): LiveControllerDeps['visibility'] | undefined {
  if (typeof document === 'undefined') return undefined;
  return {
    addEventListener: (t, fn) => document.addEventListener(t, fn),
    removeEventListener: (t, fn) => document.removeEventListener(t, fn),
    hidden: () => document.hidden,
  };
}
