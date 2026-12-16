import { TRUCK_SIM } from '../config';
import { M_PER_MILE } from '../physics/units';
import { simAt } from './lookup';
import type { RouteSimulation } from './types';

export interface Remaining {
  remainingFuelGal: number;
  /** Moving time only. */
  remainingTimeS: number;
  remainingDistanceM: number;
  /** False when progress is beyond what was simulated (the simulation stopped early). */
  covered: boolean;
}

/** Remaining forecast from the map-matched progress (m from the route start), interpolated inside the segment. */
export function remainingForecast(sim: RouteSimulation, progressM: number, idlePerM = 0, stopPerM = 0): Remaining | null {
  if (sim.distance.length < 2 || !Number.isFinite(progressM)) return null;
  const here = simAt(sim, progressM);
  if (!here) return null;
  return {
    remainingFuelGal: Math.max(0, sim.totals.fuelGal - here.fuelGal + idlePerM * (sim.totals.distanceM - here.distanceM)),
    remainingTimeS: Math.max(0, sim.totals.movingTimeS - here.timeS + stopPerM * (sim.totals.distanceM - here.distanceM)),
    remainingDistanceM: Math.max(0, sim.totals.distanceM - here.distanceM),
    covered: !here.clamped || sim.status === 'complete',
  };
}

export interface TrackedTrip {
  fuelGal: number;
  distanceM: number;
  routeBaseM?: number;
  coveredS: number;
  gapS: number;
}

export interface UpdatedForecast {
  /** Original route forecast, never modified by tracking. */
  originalFuelGal: number;
  originalTimeS: number;
  remaining: Remaining;
  /** tracked + remaining; null when coverage does not support combining them. */
  updatedTotalFuelGal: number | null;
  updatedMpg: number | null;
  /** Why the updated total is withheld (null when it is available). */
  withheldReason: string | null;
  trackedCoverage: number;
}

/**
 * Updated total = tracked fuel + remaining predicted fuel, only when (a) the tracker covered enough of the elapsed
 * time, (b) tracked distance matches the map-matched progress, and (c) the simulated terrain coverage is adequate.
 * Otherwise the route forecast and the partial trip are reported separately.
 */
export function updatedForecast(sim: RouteSimulation, trip: TrackedTrip, progressM: number, idlePerM = 0, stopPerM = 0): UpdatedForecast | null {
  const remaining = remainingForecast(sim, progressM, idlePerM, stopPerM);
  if (!remaining) return null;
  const elapsed = trip.coveredS + trip.gapS;
  const trackedCoverage = elapsed > 0 ? trip.coveredS / elapsed : 0;
  let withheld: string | null = null;
  if (!remaining.covered) withheld = 'progress is beyond the simulated route';
  else if (sim.coverage.terrainUsableFraction < TRUCK_SIM.minTerrainCoverage) withheld = 'route elevation coverage is too low';
  else if (!(trip.fuelGal >= 0) || !Number.isFinite(trip.fuelGal)) withheld = 'tracked fuel is invalid';
  else if (trackedCoverage < TRUCK_SIM.minTrackedCoverage) withheld = 'GPS tracking has too many gaps';
  else if (Math.abs(trip.distanceM - (trip.routeBaseM ?? 0) - progressM) > Math.max(1000, 0.1 * progressM)) {
    withheld = 'tracked distance does not match route progress';
  }
  const total = withheld === null ? trip.fuelGal + remaining.remainingFuelGal : null;
  const dist = trip.distanceM + remaining.remainingDistanceM;
  return {
    originalFuelGal: sim.totals.fuelGal, originalTimeS: sim.totals.movingTimeS, remaining,
    updatedTotalFuelGal: total, updatedMpg: total !== null && total > 0 ? dist / M_PER_MILE / total : null,
    withheldReason: withheld, trackedCoverage,
  };
}
