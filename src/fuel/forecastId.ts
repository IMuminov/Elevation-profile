// Names one fuel forecast, so a saved load estimate is only shown beside the figures it was made with.
import { FINANCE } from '../config';
import type { TruckProfile } from '../truck/physics/profile';
import { hashOf } from '../truck/simulation/simulationCache';
import type { Profile, Route } from '../types';

/** Loaded leg only. Price and slider position never change physical consumption. */
export function forecastId(
  r: Route,
  p: Profile,
  truck: TruckProfile,
  speedMph: number,
  tempC: number,
  idlePerM: number,
): string {
  return hashOf([
    FINANCE.fuelModelVersion,
    r.coordinates,
    p.step,
    p.demZoom,
    p.missingFraction,
    p.points,
    truck,
    tempC,
    speedMph,
    idlePerM,
  ]);
}
