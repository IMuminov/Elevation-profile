import { LONG_TRIP } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';

/** Straight-line length of the stops in order, in metres. */
export function straightLineM(stops: readonly LngLat[]): number {
  let total = 0;
  for (let i = 1; i < stops.length; i++) total += haversine(stops[i - 1]!, stops[i]!);
  return total;
}

/** True when the trip is long enough by road to be over the public truck router's 1,500 km limit (or close to it). */
export function isLongTrip(stops: readonly LngLat[]): boolean {
  return straightLineM(stops) * LONG_TRIP.roadFactor >= LONG_TRIP.minRoadM;
}
