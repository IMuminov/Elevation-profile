import { HISTORY } from '../config';
import type { RouteSimulation } from '../truck/simulation/types';
import type { At } from '../work/types';

export interface ForecastCurve { distanceM: Float64Array; timeS: Float64Array; fuelGal: Float64Array }
export interface DepartureForecast {
  id: string;
  tripId: string;
  scope: string;
  routeSignature: string;
  modelSignature: string;
  createdAt: number;
  evidenceCutoffTs: number;
  departedAt: number | null;
  pricePerGal: number | null;
  /** This initial implementation stores a moving-only prediction; it is not eligible for pump-interval scoring. */
  coverage: 'moving-only';
  curve: ForecastCurve;
}

export function forecastCandidate(input: {
  id: string; tripId: string; scope: string; routeSignature: string; modelSignature: string;
  now: number; pricePerGal: number | null; sim: RouteSimulation; simulationMode: boolean;
}): DepartureForecast | null {
  if (input.simulationMode || !input.scope || input.sim.status !== 'complete' || input.sim.coverage.terrainUsableFraction < 1) return null;
  return { id: input.id, tripId: input.tripId, scope: input.scope, routeSignature: input.routeSignature,
    modelSignature: `${HISTORY.modelVersion}:${input.modelSignature}`, createdAt: input.now, evidenceCutoffTs: input.now,
    departedAt: null, pricePerGal: input.pricePerGal, coverage: 'moving-only',
    curve: { distanceM: input.sim.distance.slice(), timeS: input.sim.timeS.slice(), fuelGal: input.sim.fuelGal.slice() } };
}

/** Only actual departure evidence, never planned appointment timestamps. The first valid candidate predating departure
 * is selected. A candidate created after departure is never backdated as the original. */
export function freezeDeparture(candidates: readonly DepartureForecast[], departure: At): DepartureForecast | null {
  if (!['gps', 'button', 'override'].includes(departure.src)) return null;
  const first = candidates.filter((c) => c.createdAt <= departure.ts && c.evidenceCutoffTs <= departure.ts)
    .sort((a, b) => a.createdAt - b.createdAt)[0];
  return first ? { ...first, departedAt: departure.ts } : null;
}
