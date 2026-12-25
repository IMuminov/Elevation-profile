// The clock each time of a trip, a gap and a recording is shown on (util/placeTime.ts says when it is the place's). Pure.
import { WORK } from '../config';
import { stopZone } from '../loads/time';
import { localTimes, showZone, zoneAt, zoneOr } from '../util/placeTime';
import { dateIn } from './clock';
import type { DayFacts } from './dayFacts';
import type { Gap, Trip } from './types';

/** Where a span of time began and where it ended. */
export interface Ends { from: string; to: string }

/** A trip starts at the shipper and ends at the receiver. */
export const tripZones = (t: Pick<Trip, 'load'>): Ends => ({ from: showZone(stopZone(t.load.pickup)), to: showZone(stopZone(t.load.delivery)) });

/** A gap starts where the load before it was delivered and ends where the next one is picked up. */
export function gapZones(g: Pick<Gap, 'fromTripId' | 'toTripId'> | null, trips: readonly Trip[]): Ends {
  const of = (id: string | null | undefined): Trip | undefined => (id ? trips.find((t) => t.id === id) : undefined);
  const from = showZone(stopZone(of(g?.fromTripId)?.load.delivery));
  const next = of(g?.toTripId);
  return { from, to: next ? showZone(stopZone(next.load.pickup)) : from };
}

/** A recorded stop's own place. */
export const pointZone = (p: { lng: number; lat: number }): string => showZone(zoneAt(p.lng, p.lat));

export type ZoneAtTime = (ts: number) => string;

/** The zone the truck was in at a moment, from its track (in time order); `other` with local times off or no track. */
export function zoneAlong(track: readonly { t0: number; lng: number; lat: number }[], other: string = WORK.weekZone): ZoneAtTime {
  if (!localTimes() || !track.length) return () => other;
  return (ts) => {
    let lo = 0, hi = track.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (track[m]!.t0 <= ts) lo = m + 1; else hi = m; }
    const p = track[Math.max(0, lo - 1)]!;
    return zoneAt(p.lng, p.lat) ?? other;
  };
}

/** Day facts with each day on the clock of the place it began at (for the usual hours of the day). */
export const factsOnPlace = (facts: readonly DayFacts[]): DayFacts[] =>
  facts.map((f) => { const s = f.samples[0]; return { ...f, tz: zoneOr(s ? zoneAt(s.lng, s.lat) : null, f.tz) }; });

const QUARTER = 15 * 60_000;
/** The moments the local date turns between two times, on the clock the truck is on then (looked at every 15 minutes). */
export function midnightsAlong(startTs: number, endTs: number, zone: ZoneAtTime): number[] {
  const date = (ts: number): string => dateIn(ts, zone(ts));
  const out: number[] = [];
  let last = date(startTs);
  for (let ts = Math.floor(startTs / QUARTER) * QUARTER + QUARTER; ts < endTs; ts += QUARTER) {
    const d = date(ts);
    if (d > last) { out.push(ts); last = d; } // going back an hour never brings the day back
  }
  return out;
}
