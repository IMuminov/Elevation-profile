// The live card on the Today page (docs/WEEKS_TRIPS_PLAN.md §6.5), read off the work model: the trip under way (its
// phase, how long it has run, the miles so far, and progress along the route while the tracker follows it), or, between
// loads, "Between loads since Tue 11:40 AM · 42 mi · 6 h 20 min" with the next booked load under it; else the next load.
import type { Load } from '../loads/api';
import { routeTitle, timesLine } from '../loads/format';
import { placeOf } from '../loads/summary';
import { zoneForState } from '../loads/time';
import type { Gap, Trip, WorkModel } from '../work/types';
import { approx, dayHour, hoursText, milesText, STATUS_WORD, WORDS } from '../weeks-page/words';

const MI = 1609.344;

export interface LiveCardModel {
  /** The load the card's buttons open: the live one, else the next booked one (none between loads with nothing booked). */
  load: Load | null;
  /** 'live': a trip under way; 'between': between loads; 'next': nothing under way, the next booked load. */
  state: 'live' | 'between' | 'next';
  title: string;
  /** 0…1 while the tracker follows the live load's route, else null (no meter). */
  fraction: number | null;
  line: string;
  /** A second, smaller line: the load's times, or between loads the next booked load. */
  sub: string;
  /** The trip the card is about (live or next). */
  trip: Trip | null;
}

/**
 * Progress along the route: the share done and "195 of 780 mi · 585 mi to go", told in the trip's loaded miles (the
 * route's own length when it has none); null when the route has no length.
 */
export function progress(track: { alongM: number; totalM: number }, loadedMiles: number | null): { fraction: number; line: string } | null {
  if (!(track.totalM > 0)) return null;
  const fraction = Math.min(Math.max(track.alongM, 0), track.totalM) / track.totalM;
  const total = loadedMiles !== null && loadedMiles > 0 ? loadedMiles : track.totalM / MI;
  const done = Math.round(total * fraction);
  const all = Math.round(total);
  return { fraction, line: `${done.toLocaleString('en-US')} of ${all.toLocaleString('en-US')} mi · ${(all - done).toLocaleString('en-US')} mi to go` };
}

/** The next booked trip (earliest start), or null. */
export function nextBooked(trips: readonly Trip[], now: number): Trip | null {
  let best: Trip | null = null;
  for (const t of trips) {
    if (t.status !== 'booked' || t.startTs === null || t.startTs < now - 86_400_000) continue;
    if (!best || t.startTs < (best.startTs ?? Infinity)) best = t;
  }
  return best;
}

/** "Between loads since Tue 11:40 AM · 42 mi · 6 h 20 min". */
export function betweenLine(g: Gap, now: number): string {
  const miles = g.emptyMiles ? ` · ${approx(g.emptyMiles.est)}${milesText(g.emptyMiles.v)}` : '';
  return `${WORDS.betweenSince} ${dayHour(g.startTs)}${miles} · ${hoursText(Math.max(0, now - g.startTs) / 3_600_000)}`;
}

/** "Trailer dropped at the shipper Sun 6:46 PM", in the shipper's own zone, when the truck dropped one and left. */
export function dropLine(t: Pick<Trip, 'drop' | 'load'>): string {
  if (!t.drop) return '';
  const zone = zoneForState(placeOf(t.load.pickup)?.state);
  const when = new Intl.DateTimeFormat('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) }).format(t.drop.startTs);
  return `Trailer dropped at the shipper ${when}`;
}

/** "Loaded · 5 h 20 min · 120 mi so far": the phase, how long the trip has run, the recorded miles so far. */
function phaseLine(t: Trip, now: number): string {
  const ran = t.startTs === null ? '' : ` · ${hoursText(Math.max(0, now - t.startTs) / 3_600_000)}`;
  const gps = t.miles.gps !== null && t.miles.gps > 0 ? ` · ${milesText(t.miles.gps)} so far` : '';
  return `${STATUS_WORD[t.status]}${ran}${gps}`;
}

/**
 * `track` is the tracker's distance along the live load's route and the route's length (meters), or null when it is not
 * following it. The progress line is told in the trip's loaded miles (the share of the route done, times those), so
 * Today and Weeks show one number for one load; the route's own length stands in when the trip has none.
 */
export function liveCardModel(work: Pick<WorkModel, 'current' | 'openGap' | 'trips'>, now: number, track: { alongM: number; totalM: number } | null): LiveCardModel | null {
  const t = work.current;
  if (t) {
    const base = { load: t.load, trip: t, state: 'live' as const, title: routeTitle(t.load), sub: timesLine(t.load) };
    const p = track ? progress(track, t.miles.loaded?.v ?? null) : null;
    if (p) return { ...base, ...p };
    return { ...base, fraction: null, line: phaseLine(t, now) };
  }
  const next = nextBooked(work.trips, now);
  const dropped = next ? dropLine(next) : '';
  const nextText = next ? `Next: ${routeTitle(next.load)} · ${timesLine(next.load)}${dropped ? ` · ${dropped}` : ''}` : 'No load booked yet.';
  if (work.openGap) {
    return { load: next?.load ?? null, trip: next, state: 'between', title: WORDS.between, fraction: null, line: betweenLine(work.openGap, now), sub: nextText };
  }
  if (!next) return null;
  return { load: next.load, trip: next, state: 'next', title: routeTitle(next.load), fraction: null, line: timesLine(next.load), sub: dropped };
}
