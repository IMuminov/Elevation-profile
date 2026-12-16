import { HISTORY, FINANCE } from '../config';
import type { Profile, Route } from '../types';
import type { TruckProfile } from '../truck/physics/profile';
import { hashOf } from '../truck/simulation/simulationCache';
import type { scenarioFor } from './context';

/** Loaded leg only. Price and slider position never change physical consumption. */
export function forecastId(
  r: Route,
  p: Profile,
  truck: TruckProfile,
  scenario: ReturnType<typeof scenarioFor>,
  tempC: number,
  idlePerM: number,
) {
  const b = scenario.behavior;
  return hashOf([
    FINANCE.fuelModelVersion,
    HISTORY.modelVersion,
    r.coordinates,
    p.step,
    p.demZoom,
    p.missingFraction,
    p.points,
    truck,
    tempC,
    scenario.reference,
    scenario.promoted,
    b.source,
    b.tripCount,
    b.matchedMiles,
    b.stoppedSPerM,
    idlePerM,
  ]);
}
