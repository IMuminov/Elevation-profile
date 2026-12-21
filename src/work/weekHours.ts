// Your 168 hours (docs/WEEKS_TRIPS_PLAN.md §6.2 section 8, Part 8): the calendar week cut out of the trips' phases,
// the gap pieces and their stops into seven classes, whichever trip they belong to. On loads: driving, at the shipper
// and receiver, stopped. Between loads: driving empty, idle (engine on), stopped with the engine off. And not
// recorded. And not in the truck (a rental car to another truck). The classes add up to the week's length (168 h; 167 or 169 h in a week the clocks change), cut at `now` in
// the current week. Pure.
import { WORK } from '../config';
import { wallToEpoch } from '../loads/time';
import { addDays } from './clock';
import { offMs, type Span } from './offTruck';
import type { GapPiece, Phase, TimeSplit, Trip, WeekHours } from './types';

/** The track's time split of any span (`Track.time`); null: no track at all. */
export type TimeOf = (fromTs: number, toTs: number) => TimeSplit;

export const emptyHours = (): WeekHours => ({ loadDrivingS: 0, onSiteS: 0, loadStoppedS: 0, emptyDrivingS: 0, betweenIdleS: 0, betweenOffS: 0, unrecordedS: 0, offTruckS: 0 });

/** Seconds of the seven classes; their sum is the week's (elapsed) seconds. */
export const hoursTotalS = (h: WeekHours): number =>
  h.loadDrivingS + h.onSiteS + h.loadStoppedS + h.emptyDrivingS + h.betweenIdleS + h.betweenOffS + h.unrecordedS + h.offTruckS;

const clip = (a: number, b: number, from: number, to: number): [number, number] | null => {
  const s = Math.max(a, from), e = Math.min(b, to);
  return e > s ? [s, e] : null;
};

/** A span of `lenS` seconds: driving, the recorder's holes, and what is left; each capped so nothing goes negative. */
function split(t: TimeSplit | null, lenS: number): { driveS: number; unrecS: number; restS: number; idleS: number } | null {
  if (!t || t.movingS === null) return null;
  const driveS = Math.min(lenS, Math.max(0, t.movingS));
  const unrecS = Math.min(lenS - driveS, Math.max(0, t.unrecordedS ?? 0));
  const restS = lenS - driveS - unrecS;
  return { driveS, unrecS, restS, idleS: Math.min(restS, Math.max(0, t.idleS ?? 0)) };
}

/**
 * The week starting Monday `key` (week clock). A phase of a trip and a gap piece are cut to the week; with no track
 * over a span (`time` null, or no sample and no stop in it) the whole span is not recorded, except the time at the
 * shipper and the receiver, which the four moments give. Time in no trip and no gap (before the first trip) is not
 * recorded either. Stopped on a load = the loaded phase's time that is neither driving nor a hole in the recording;
 * between loads, what is neither driving, idle nor a hole counts as engine off (engine-unknown stops and the truck
 * standing with the logger off included).
 */
export function weekHours(key: string, trips: readonly Trip[], pieces: readonly GapPiece[], now: number, time: TimeOf | null, off: readonly Span[] = []): WeekHours {
  const startTs = wallToEpoch(key, 0, WORK.weekZone);
  const endTs = Math.min(wallToEpoch(addDays(key, 7), 0, WORK.weekZone), Math.max(now, startTs));
  const h = emptyHours();
  let placedS = 0;
  // the time not in the truck is its own class: taken out of the span it lies in (the track's split of a span leaves it
  // out of every other class)
  let offPlacedS = 0;
  const offIn = (c: [number, number]): number => { const s = offMs(off, c[0], c[1]) / 1000; h.offTruckS += s; offPlacedS += s; return s; };
  const phaseIn = (p: Phase): void => {
    const c = clip(p.startTs, p.endTs ?? now, startTs, endTs);
    if (!c) return;
    placedS += (c[1] - c[0]) / 1000;
    const lenS = (c[1] - c[0]) / 1000 - offIn(c);
    if (p.kind !== 'loaded') { h.onSiteS += lenS; return; }
    const s = split(time ? time(c[0], c[1]) : null, lenS);
    if (!s) { h.unrecordedS += lenS; return; }
    h.loadDrivingS += s.driveS; h.unrecordedS += s.unrecS; h.loadStoppedS += s.restS;
  };
  for (const t of trips) if (t.status !== 'booked') for (const p of t.phases) phaseIn(p);
  for (const p of pieces) {
    const c = clip(p.startTs, p.endTs, startTs, endTs);
    if (!c) continue;
    placedS += (c[1] - c[0]) / 1000;
    const lenS = (c[1] - c[0]) / 1000 - offIn(c);
    // a piece lies in one week: its own split is the week's, unless `now` cut it shorter
    const t = c[0] === p.startTs && c[1] === p.endTs ? p.time : time ? time(c[0], c[1]) : null;
    const s = split(t, lenS);
    if (!s) { h.unrecordedS += lenS; continue; }
    h.emptyDrivingS += s.driveS; h.unrecordedS += s.unrecS; h.betweenIdleS += s.idleS; h.betweenOffS += s.restS - s.idleS;
  }
  // what no trip and no gap holds (before the first trip): no figure says what the truck did
  const offRestS = Math.max(0, offMs(off, startTs, endTs) / 1000 - offPlacedS);
  h.offTruckS += offRestS;
  h.unrecordedS += Math.max(0, (endTs - startTs) / 1000 - placedS - offRestS);
  return h;
}
