// Every label of the Weeks page in one place (docs/WEEKS_TRIPS_PLAN.md §6; reading A3: the category is "Between
// loads"), and the small pure formatters the screens share. Pure: unit-tested.
import { WORK } from '../config';
import { usdCents, usdWhole } from '../money/summary';
import type { StopKind } from '../trip/types';
import type { Num, Src, TripStatus } from '../work/types';

export const WORDS = {
  page: 'Weeks',
  /** The back button of a screen pushed over the Trip screen. */
  trip: 'Trip',
  segments: { week: 'Week', trips: 'Trips', month: 'Month' },
  between: 'Between loads',
  betweenSince: 'Between loads since',
  addCost: 'Add a cost',
  data: 'Data',
  refresh: 'Refresh',
  net: 'Net',
  netSoFar: 'Net so far',
  tripEarned: 'Trip earned',
  noTrips: 'No trips this week yet.',
  noLoads: 'No loads yet. Forward a load from the load board to your bot in Telegram.',
  undated: 'No date',
  /** Why a figure that needs the recorded track is `—` (Parts 7–9). */
  waitsForDays: 'waits for the Trip Logger’s days in the app',
  /** A span the Trip Logger did not record (or whose days are not read yet). */
  noRecording: 'no recording',
  /** The Road section of a trip whose recorded terrain is not shown (work/terrainOf terrainProblem), by the reason. */
  terrainImplausible: 'The elevation along this track came out with more climb than any road has: a bad stretch of GPS or of the elevation map, so it is not shown.',
  terrainPartial: 'Too little of this track had elevation that could be trusted, so the figures would be for part of the trip only. They are not shown.',
  /** The pipeline's chip, when the browser saves data (§5.2). */
  readNow: 'Read now',
  /** Where the trip chart sends the reader for what it does not draw (the facts carry no altitude). */
  chartLater: 'The elevation while loaded is under Road; the weather under Weather.',
  showTrack: 'Show the recorded track on the Map',
  hours168: 'Your 168 hours',
  /** A side swipe past either end of the weeks or the trips (read out). */
  newestWeek: 'This is the newest week.',
  oldestWeek: 'This is the oldest week.',
  newestTrip: 'This is the newest trip.',
  oldestTrip: 'This is the oldest trip.',
} as const;

/** A recorded stop's kind, as a stop row names it. */
export const STOP_WORD: Record<StopKind, string> = {
  pickup: 'Pickup', delivery: 'Delivery', fuel: 'Fuel stop', rest: 'Rest stop', traffic: 'Short stop', weigh: 'Weigh station', unknown: 'Stop',
};

export const STATUS_WORD: Record<TripStatus, string> = {
  booked: 'Booked', 'at-pickup': 'At shipper', loaded: 'Loaded', 'at-delivery': 'At receiver', closed: 'Closed',
};

/** Where a moment came from, as the Trip screen names it (§6.3 section 5). */
export const MOMENT_SRC: Partial<Record<Src, string>> = {
  override: 'Corrected', button: 'Bot', gps: 'Logger', board: '≈ Appointment', statement: '≈ Statement',
};

/** Where a figure came from, in words. */
export const SRC_WORD: Record<Src, string> = {
  statement: 'the statement', scale: 'a scale ticket', dash: 'the dash', fillups: 'the fill-ups', button: 'the bot',
  gps: 'the Trip Logger', board: 'the load', route: 'the truck route', model: 'the fuel model', typed: 'typed in the app',
  assumed: 'assumed', override: 'corrected by hand',
};

/** `≈ ` in front of an estimate. */
export const approx = (est: boolean): string => (est ? '≈ ' : '');
/** A dollar figure or `—`. */
export const usdOr = (n: number | null, est = false): string => (n === null ? '—' : `${approx(est)}${usdWhole(n)}`);
export const centsOr = (n: number | null): string => (n === null ? '—' : usdCents(n));
/** A signed dollar figure: `+$1,200`, `−$58`. */
export const signedUsd = (n: number): string => `${Math.abs(n) < 0.5 ? '' : n < 0 ? '−' : '+'}${usdWhole(Math.abs(n))}`;
export const milesText = (n: number): string => `${Math.round(n).toLocaleString('en-US')} mi`;
export const numMiles = (m: Num | null): string => (m === null ? '—' : `${approx(m.est)}${milesText(m.v)}`);
export const pct = (share: number): string => `${Math.round(share * 100)}%`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
export const galText = (n: number): string => `${n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 1 : 0 })} gal`;

/** 34.5 h → "1 d 10 h"; 18.5 h → "18 h 30 min"; 0.4 h → "24 min". */
export function hoursText(hours: number): string {
  const min = Math.round(hours * 60);
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) { const m = min % 60; return `${Math.floor(min / 60)} h${m ? ` ${m} min` : ''}`; }
  const h = Math.round(min / 60);
  return `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ''}`;
}

const fmt = new Map<string, Intl.DateTimeFormat>();
function dtf(zone: string, o: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${zone}|${JSON.stringify(o)}`;
  let f = fmt.get(key);
  if (!f) fmt.set(key, (f = new Intl.DateTimeFormat('en-US', { timeZone: zone, ...o })));
  return f;
}
/** "Fri 8 AM", "Sat 6:30 PM" on a zone's clock (the week clock by default). */
export function dayHour(ts: number, zone: string = WORK.weekZone): string {
  const p = Object.fromEntries(dtf(zone, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).formatToParts(ts).map((x) => [x.type, x.value]));
  return `${p.weekday} ${p.hour}${p.minute === '00' ? '' : `:${p.minute}`} ${p.dayPeriod}`;
}
/** "Tue Dec 8, 11:40 AM" on a zone's clock. */
export const dayTime = (ts: number, zone: string = WORK.weekZone): string =>
  dtf(zone, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ts);

/** "Tue Dec 8" on a zone's clock. */
export const dayLabel = (ts: number, zone: string = WORK.weekZone): string => dtf(zone, { weekday: 'short', month: 'short', day: 'numeric' }).format(ts);
/** "11:40 AM" on a zone's clock. */
export const clockText = (ts: number, zone: string = WORK.weekZone): string => dtf(zone, { hour: 'numeric', minute: '2-digit' }).format(ts);

/** The change of a rate against the mean of the weeks before: "+12% vs 4 wks"; null when either is missing. */
export function changeText(now: number | null, before: number | null, weeks: number): string | null {
  if (now === null || before === null || before === 0) return null;
  const d = (now - before) / Math.abs(before);
  const sign = Math.round(d * 100) === 0 ? '±' : d > 0 ? '+' : '−';
  return `${sign}${Math.abs(Math.round(d * 100))}% vs ${weeks} ${weeks === 1 ? 'wk' : 'wks'}`;
}
