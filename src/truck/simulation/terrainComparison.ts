import { TRUCK_SIM } from '../config';
import type { TruckProfile } from '../physics/profile';
import type { Drivetrain } from '../physics/transmissionModel';
import type { TruckTerrain } from '../terrain/types';
import { simAt } from './lookup';
import { simulateRoute } from './routeSimulator';
import type { RouteSimulation, SimOptions } from './types';

/** Same distance and sampling as `t`, zero grade everywhere, every sample reliable. */
export function flatTerrain(t: TruckTerrain): TruckTerrain {
  const n = t.distance.length;
  const zeros = (): Float64Array => new Float64Array(n);
  return {
    ...t,
    elevation: t.elevation, // kept: the air density follows the real elevation, so the flat run differs by grade only
    responsiveGrade: zeros(), fuelGrade: zeros(), sustainedGrade: zeros(),
    quality: new Array(n).fill('reliable'),
    coverage: { ...t.coverage, reliableM: t.coverage.totalM, estimatedM: 0, lowM: 0, unavailableM: 0, usableFraction: 1 },
  };
}

function hashLimits(o: SimOptions): string {
  let h = 2166136261;
  for (const l of o.speedLimits ?? []) {
    for (const x of [l.startM, l.endM, l.mps]) h = Math.imul(h ^ Math.round(x * 100), 16777619) >>> 0;
  }
  return `${o.speedLimits?.length ?? 0}:${h}`;
}

/** Cache key: everything the flat result depends on (terrain only through its length and spacing). */
export function flatKey(t: TruckTerrain, profile: TruckProfile, o: SimOptions): string {
  const n = t.distance.length;
  return JSON.stringify([
    n, t.stepM, t.distance[n - 1] ?? 0, profile, o.targetSpeedMps, o.initialSpeedMps ?? null, o.endSpeedMps ?? null,
    o.massKg ?? null, o.massSchedule ?? null, o.maxDtS ?? null, o.seaLevelTempC ?? null, o.descentOverspeedMps ?? null,
    o.drivetrainEngaged ?? null, Array.from(t.distance), Array.from(t.elevation), hashLimits(o),
  ]);
}

/** Small bounded LRU cache of flat counterfactuals. */
export class FlatCache {
  private readonly map = new Map<string, RouteSimulation>();
  constructor(private readonly max: number = TRUCK_SIM.flatCacheMax) {}
  get size(): number { return this.map.size; }
  get(key: string): RouteSimulation | undefined {
    const v = this.map.get(key);
    if (v) { this.map.delete(key); this.map.set(key, v); }
    return v;
  }
  set(key: string, v: RouteSimulation): void {
    this.map.delete(key);
    this.map.set(key, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}

/** Flat equivalent: same distance, profile, target, limits and initial/end conditions; cached when a cache is given. */
export function flatEquivalent(
  t: TruckTerrain, profile: TruckProfile, dt: Drivetrain, opts: SimOptions, cache?: FlatCache,
): RouteSimulation {
  const key = cache ? flatKey(t, profile, opts) + JSON.stringify(dt) : '';
  const hit = cache?.get(key);
  if (hit) return hit;
  const sim = simulateRoute(flatTerrain(t), profile, dt, opts);
  // A cancelled run is partial: never cache it.
  if (cache && sim.status !== 'aborted') cache.set(key, sim);
  return sim;
}

export interface TerrainImpact {
  /** actual - flat, compared over the same distance. Positive = extra fuel; negative = modelled saving. */
  fuelGal: number;
  timeS: number;
  /** Fuel impact as a fraction of the flat fuel (null when flat fuel is 0). */
  fuelFraction: number | null;
  comparedDistanceM: number;
  /** False when either run did not finish the route (impact covers only the common distance). */
  complete: boolean;
  label: string;
}

/**
 * Modelled counterfactual (not a measured loss). Equal start/end elevation does NOT imply zero impact: climbs cost
 * more than descents save, because no energy is regenerated.
 */
export function terrainImpact(actual: RouteSimulation, flat: RouteSimulation): TerrainImpact | null {
  if (actual.distance.length < 2 || flat.distance.length < 2) return null;
  const common = Math.min(actual.totals.distanceM, flat.totals.distanceM);
  const a = simAt(actual, common);
  const f = simAt(flat, common);
  if (!a || !f) return null;
  const fuel = a.fuelGal - f.fuelGal;
  return {
    fuelGal: fuel, timeS: a.timeS - f.timeS, fuelFraction: f.fuelGal > 0 ? fuel / f.fuelGal : null,
    comparedDistanceM: common, complete: actual.status === 'complete' && flat.status === 'complete',
    label: 'Modelled counterfactual vs a flat road, not a measured loss.',
  };
}
