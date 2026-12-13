// What the work model takes from the enrichment and the saved estimate (docs/WEEKS_TRIPS_PLAN.md §4.5, §6.3 sections
// 9–10): the planned route's terrain when there is no recording, and the parts per cause scaled to the trip's gallons
// so the "Where the fuel went" bars add up to the fuel the trip was charged. Pure.
import { GRADE_CLASSES } from '../config';
import type { FuelRecord } from '../loads/fuelRecord';
import type { TraceParts } from '../truck/simulation/drivenTrace';
import type { TripTerrain } from './types';

/** A v2 estimate's planned route as the trip's terrain ("planned route"); null without one. */
export function routeTerrain(r: FuelRecord | null | undefined): TripTerrain | null {
  if (!r || r.v !== 2 || r.climbM === undefined || r.descentM === undefined || r.maxElevM === undefined) return null;
  return { src: 'route', climbM: r.climbM, descentM: r.descentM, maxElevM: r.maxElevM, minElevM: null, steepestPct: null, milesByGrade: GRADE_CLASSES.map(() => 0), trustedShare: null };
}

/** The model's parts scaled to `gal` (each part by the same factor, so they still add up); as modelled without `gal`. */
export function scaledParts(p: TraceParts, gal: number | null): TraceParts {
  const k = gal !== null && p.total > 0 ? gal / p.total : 1;
  return { baseline: p.baseline * k, terrain: p.terrain * k, wind: p.wind * k, idle: p.idle * k, speed: p.speed * k, stopGo: p.stopGo * k, total: p.total * k };
}
