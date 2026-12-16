import type { RouteSimulation } from '../truck/simulation/types';
import { forecastCandidate } from './departure';
import { sharedDepartureDb } from './departureStore';
import { historyScope } from './scope';

export async function recordReroute(
  tripId: string,
  routeSignature: string,
  modelSignature: string,
  sim: RouteSimulation,
  pricePerGal: number | null,
  now: number,
) {
  const scope = historyScope();
  if (!scope) return;
  const f = forecastCandidate({
    id: 'reroute:' + routeSignature,
    tripId,
    scope,
    routeSignature,
    modelSignature,
    sim,
    pricePerGal,
    now,
    version: 'reroute',
    simulationMode: false,
  });
  if (f) await (await sharedDepartureDb()).putCandidate(f);
}
