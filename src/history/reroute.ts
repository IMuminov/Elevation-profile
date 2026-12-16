import type { RouteSimulation } from '../truck/simulation/types';
import { simAt } from '../truck/simulation/lookup';
import { forecastCandidate, type ForecastCurve } from './departure';
import { sharedDepartureDb } from './departureStore';
import { historyScope } from './scope';

/** Rebase the remaining curve at the first trustworthy position, including partial grid intervals. */
export function remainingCurve(sim: RouteSimulation, progressM: number): ForecastCurve | null {
  const start = simAt(sim, progressM);
  if (!start || start.clamped || progressM < 0) return null;
  const first = sim.distance.findIndex((x) => x > sim.distance[0]! + progressM);
  if (first < 0) return null;
  function suffix(values: Float64Array, offset: number) {
    const out = new Float64Array(values.length - first + 1);
    for (let i = first; i < values.length; i++) out[i - first + 1] = values[i]! - offset;
    return out;
  }
  return {
    distanceM: suffix(sim.distance, sim.distance[0]! + progressM),
    timeS: suffix(sim.timeS, start.timeS),
    fuelGal: suffix(sim.fuelGal, start.fuelGal),
  };
}

export async function recordReroute(
  tripId: string,
  routeSignature: string,
  modelSignature: string,
  sim: RouteSimulation,
  pricePerGal: number | null,
  now: number,
  version: 'late' | 'reroute',
  progressM: number,
  scope: string,
) {
  if (historyScope() !== scope) return;
  const curve = remainingCurve(sim, progressM);
  if (!curve) return;
  const f = forecastCandidate({
    id: version + ':' + routeSignature + ':' + now,
    tripId,
    scope,
    routeSignature,
    modelSignature,
    sim,
    pricePerGal,
    now,
    version,
    simulationMode: false,
  });
  if (!f) return;
  const db = await sharedDepartureDb();
  if (historyScope() === scope) await db.putCandidate({ ...f, curve, remainingFromM: progressM });
}
