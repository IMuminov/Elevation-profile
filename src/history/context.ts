import type { WorkModel } from '../work/types';
import type { HistoryTrip } from './types';
import type { FuelValidation } from './validation';
import { pairedMetrics } from './validation';
import { historyScope, preferences } from './scope';
import { corridorCells } from './derive';
import { selectBehavior } from './behavior';
import type { LngLat } from '../types';
import { M_PER_MILE } from '../truck/physics/units';

let state: {
  scope: string | null;
  trips: HistoryTrip[];
  scores: FuelValidation[];
  engine: WorkModel['engine'];
  error?: string;
} = { scope: null, trips: [], scores: [], engine: undefined };
const subscribers = new Set<() => void>();
export function observeHistory(fn: () => void) {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}
export function publishHistory(next: typeof state) {
  state = next;
  for (const fn of subscribers) fn();
}
export function currentHistory() {
  return state.scope === historyScope()
    ? state
    : { scope: null, trips: [], scores: [], engine: undefined, error: undefined };
}
export function scenarioFor(
  points: readonly LngLat[],
  massKg: number,
  cruise: number,
  cutoffTs = Date.now(),
) {
  const h = currentHistory(),
    p = preferences();
  const behavior = selectBehavior(h.trips, {
    vehicleId: p.vehicle,
    trailerId: p.trailer,
    cutoffTs,
    massKg,
    lanes: h.trips.length ? corridorCells(points) : [],
  });
  const speed =
    behavior.meanMovingMps === null || behavior.meanMovingMps <= 0
      ? cruise
      : Math.min(cruise, Math.round((behavior.meanMovingMps * 36000) / M_PER_MILE) / 10);
  const promoted = behavior.source !== 'default' && pairedMetrics(h.scores).promoted;
  return { speed, promoted, behavior, reference: promoted ? speed : cruise };
}
