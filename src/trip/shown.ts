// The recorded track drawn on the map (one at a time): a recorded day (the old Trips page sets it) or a trip's points
// (Weeks → a trip → "Show the recorded track on the Map", Part 8). The map layer follows it.
import type { RecordedDay, TrackPoint } from './types';

type Listener = (points: readonly TrackPoint[] | null) => void;
let current: readonly TrackPoint[] | null = null;
const subs = new Set<Listener>();

export const shownTrack = (): readonly TrackPoint[] | null => current;
/** Any track: the points in time order; null clears it. */
export function showPoints(points: readonly TrackPoint[] | null): void {
  current = points && points.length ? points : null;
  for (const fn of [...subs]) fn(current);
}
export const showDay = (day: RecordedDay | null): void => showPoints(day ? day.points : null);
export function onShownTrack(fn: Listener): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
