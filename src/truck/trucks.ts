// Which truck (pure). The owner's trucks and the day each was picked up: fill-ups, calibration rows and trips from then on
// are that truck's. The pick-up times are TRIP.link.laterTrucks (they also carry each dash's correction).
import { TRIP, WORK } from '../config';
import { clockIn, wallClock, type Fillup } from '../fuel/fillups';
import { TRUCKS } from './config';

export type TruckId = (typeof TRUCKS)[number]['id'];

export const truckSpec = (id: TruckId): (typeof TRUCKS)[number] => TRUCKS.find((t) => t.id === id) ?? TRUCKS[0];
export const isTruckId = (x: unknown): x is TruckId => TRUCKS.some((t) => t.id === x);

/** The truck driven at `wall` ("YYYY-MM-DDTHH:MM", the clock where the truck was). */
export function truckAtWall(wall: string): TruckId {
  const changes = TRIP.link.laterTrucks.filter((t) => wall >= t.from).length;
  return TRUCKS[Math.min(changes, TRUCKS.length - 1)]!.id;
}
/** The truck driven at a moment (ms), on the work week's clock. */
export const truckAt = (ts: number): TruckId => truckAtWall(clockIn(new Date(ts), WORK.weekZone));

/** The fill-ups of one truck; one with an unreadable time belongs to none. */
export const truckFillups = (fillups: readonly Fillup[], id: TruckId): Fillup[] =>
  fillups.filter((f) => { const w = wallClock(f); return w !== null && truckAtWall(w) === id; });

/** A stretch of time is a truck's only when it starts and ends in it. */
export const spanIsTrucks = (fromTs: number, toTs: number, id: TruckId): boolean => truckAt(fromTs) === id && truckAt(toTs) === id;
