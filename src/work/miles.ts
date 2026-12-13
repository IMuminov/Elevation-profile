// Miles of trips and gaps (docs/WEEKS_TRIPS_PLAN.md §4.1). The load's information is the authority, the track
// cross-checks it. Each figure keeps its source. Pure.
import { WORK } from '../config';
import type { Load } from '../loads/api';
import { intervalTrack } from '../trip/intervalTrack';
import type { Step } from '../trip/steps';
import { M_PER_MI } from '../util/units';
import type { GapPiece, Num, QualityNote, TripMiles } from './types';

/** What the track says about a span: its miles and the share of its time it accounts for (0–1). */
export interface SpanGps { miles: number; coverage: number }
/** The track over [fromTs, toTs), or null without any track there. Injected: the day facts give it (Part 7). */
export type GpsOf = (fromTs: number, toTs: number) => SpanGps | null;

const pos = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
/** GPS counts for a span only when it covers enough of its time. */
const usable = (g: SpanGps | null | undefined): g is SpanGps => !!g && g.coverage >= WORK.miles.minCoverage;

/**
 * §4.1 for a span over recorded steps: Σ `driveM` plus the straight-line length of holes where the truck moved; coverage
 * = (seconds with track + seconds of parked holes) ÷ the span's seconds. Null when the span has no step.
 */
export function gpsFromSteps(steps: readonly Step[]): GpsOf {
  return (fromTs, toTs) => {
    if (!(toTs > fromTs)) return null;
    const t = intervalTrack(steps, fromTs, toTs, null, null);
    if (t.coveredS <= 0) return null;
    return { miles: (t.driveM + t.movedM) / M_PER_MI, coverage: Math.min(1, (t.coveredS + t.parkedS) / ((toTs - fromTs) / 1000)) };
  };
}

/** The board's loaded miles: `miles.loaded`, else `total − deadhead`. */
export function boardLoadedMiles(load: Pick<Load, 'miles'>): number | null {
  const m = load.miles;
  if (pos(m?.loaded)) return m.loaded;
  if (pos(m?.total) && pos(m?.deadhead) && m.total >= m.deadhead) return m.total - m.deadhead;
  return null;
}

/**
 * A trip's loaded miles, the first source that has them (owner, 2026-12-13: the miles of the loads sent to the bot are
 * accurate, zip to zip; the weekly statement's are not and are never used): the load's (`miles.loaded`, or
 * `total − deadhead`); the planned truck route pickup → delivery (`FuelRecord.loadedMiles`); the GPS of the `loaded`
 * phase when it covers enough of it. `gps` is that phase's track (yard moves on site are not in it); it also cross-checks.
 */
export function loadedMiles(load: Pick<Load, 'miles'>, routeMiles: number | null | undefined, gps: SpanGps | null): TripMiles {
  const board = boardLoadedMiles(load);
  const loaded: Num | null = board !== null ? { v: board, src: 'board', est: false }
    : pos(routeMiles) && routeMiles > 0 ? { v: routeMiles, src: 'route', est: false }
    : usable(gps) ? { v: gps.miles, src: 'gps', est: false }
    : null;
  return { loaded, gps: gps ? gps.miles : null, coverage: gps ? gps.coverage : null };
}

/**
 * A gap's empty miles, the first source that has them: the deadhead of the load the gap leads to (owner: accurate); the
 * GPS of the gap when it covers enough of it. The weekly statement's empty miles are never used (owner: "not accurate").
 * `next` is null for an open gap that leads to no booked load yet.
 */
export function emptyMiles(next: Pick<Load, 'miles'> | null, gps: SpanGps | null): Num | null {
  if (next && pos(next.miles?.deadhead)) return { v: next.miles.deadhead, src: 'board', est: false };
  if (usable(gps)) return { v: gps.miles, src: 'gps', est: false };
  return null;
}

/**
 * A gap's miles shared over its pieces: by the GPS miles of each piece when every piece has track, else by time. One
 * piece takes them all. A share cut by time is an estimate.
 */
export function splitMiles(miles: Num | null, pieces: readonly Pick<GapPiece, 'startTs' | 'endTs'>[], gpsOf: GpsOf | null): (Num | null)[] {
  if (!miles) return pieces.map(() => null);
  if (pieces.length === 1) return [miles];
  const gps = gpsOf ? pieces.map((p) => gpsOf(p.startTs, p.endTs)) : [];
  const byGps = gpsOf !== null && gps.every((g) => g !== null) && gps.reduce((t, g) => t + g!.miles, 0) > 0;
  const weights = byGps ? gps.map((g) => g!.miles) : pieces.map((p) => p.endTs - p.startTs);
  const total = weights.reduce((t, w) => t + w, 0);
  return weights.map((w) => ({ v: total > 0 ? (miles.v * w) / total : 0, src: miles.src, est: miles.est || !byGps }));
}

const fmt = (n: number): string => Math.round(n).toLocaleString('en-US');

/**
 * The GPS against the miles used, when the track covers the span and the miles come from elsewhere: a warning above
 * `WORK.miles.crossCheckWarnShare` ("GPS: 812 mi, +4.1 % against the load's 780 mi"), else null.
 */
export function crossCheck(used: Num | null, gps: SpanGps | null, what = "the load's"): QualityNote | null {
  if (!used || used.src === 'gps' || used.v <= 0 || !usable(gps)) return null;
  const share = (gps.miles - used.v) / used.v;
  if (Math.abs(share) <= WORK.miles.crossCheckWarnShare) return null;
  const pct = `${share > 0 ? '+' : '−'}${Math.abs(share * 100).toFixed(1)} %`;
  return { level: 'warn', text: `GPS: ${fmt(gps.miles)} mi, ${pct} against ${what} ${fmt(used.v)} mi` };
}
