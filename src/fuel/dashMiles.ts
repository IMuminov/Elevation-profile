// Dash miles → ground (milepost) miles, for the truck driven at the time (pure). Every truck's dash counts a little
// differently: the owner checks it against the mileposts and the factors are in TRIP.link (config).
import { TRIP } from '../config';

/** Ground miles per dash mile of the truck driven at `wall` ("YYYY-MM-DDTHH:MM", the clock where the truck was). */
export function dashFactorAt(wall: string | null): number {
  let factor: number = TRIP.link.groundMilesPerDashMile;
  if (wall !== null) for (const t of TRIP.link.laterTrucks) if (wall >= t.from) factor = t.groundMilesPerDashMile;
  return factor;
}

/**
 * The factor for the mileage log's readings, by the date their truck was picked up. A log started before the first of
 * `laterTrucks` keeps its readings as typed, as it always did.
 */
export function readingFactor(startDate: string): number {
  let factor = 1;
  for (const t of TRIP.link.laterTrucks) if (startDate >= t.from.slice(0, 10)) factor = t.groundMilesPerDashMile;
  return factor;
}
