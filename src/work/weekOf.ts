// The week a trip belongs to, whole (docs/WEEKS_TRIPS_PLAN.md §3.3): the pay week of the statement that lists it; else
// the week of its pickup date (the carrier's rule); else the week of its delivery date; else none (undated). Pure.
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { parseStopWhen } from '../loads/time';
import { dateIn, mondayOfDate } from './clock';
import type { Trip } from './types';

export interface WeekOf { key: string; src: NonNullable<Trip['weekSrc']> }

/**
 * Rules 1–3 of §3.3. `startTs` (the trip's start, from `momentTimes`) stands in for the pickup date of a load whose
 * board has no date but whose trip is dated all the same (a hand correction, a tap in the bot): its date on the week clock.
 */
export function weekOf(load: Load, startTs: number | null = null): WeekOf | null {
  if (load.settledWeek) return { key: mondayOfDate(load.settledWeek), src: 'statement' };
  const pick = parseStopWhen(load.pickup?.when)?.date;
  if (pick) return { key: mondayOfDate(pick), src: 'pickup-date' };
  const del = parseStopWhen(load.delivery?.when)?.date;
  if (del) return { key: mondayOfDate(del), src: 'delivery-date' };
  if (startTs !== null && Number.isFinite(startTs)) return { key: mondayOfDate(dateIn(startTs, WORK.weekZone)), src: 'pickup-date' };
  return null;
}
