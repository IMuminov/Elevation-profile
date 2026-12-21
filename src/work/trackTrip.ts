// The Trip Logger's track as the work model reads it (docs/WEEKS_TRIPS_PLAN.md §4.1–§4.3, Part 7): the day facts of
// the recorded days and the loads' geocoded places → the stops linked to loads and fill-ups (`linkTrip`), with the
// engine hours of each fill-up interval placed on them (`engineTime`, `applyEngineHours`); the GPS miles and coverage
// of any span; the time of any span split into moving, stopped, idle, engine off, engine unknown and unrecorded; the
// idle of the slices of a fill-up interval. Pure: the geocoding is done before, in the pipeline.
import { WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import { applyEngineHours, engineTime, type EngineTime } from '../trip/engineHours';
import type { ZoneOf } from '../trip/fillupLink';
import { intervalTrack } from '../trip/intervalTrack';
import { linkTrip, type LoadPlaces } from '../trip/link';
import type { EngineState, Segment, Stop } from '../trip/types';
import { M_PER_MI } from '../util/units';
import { addDays, dateIn } from './clock';
import { factsByDate, holesOf, stepsOf, type DayFacts, type FactHole, type FactSample } from './dayFacts';
import { drivingOf } from './driving';
import { shareOffTrack, type IdleSlice } from './idleAlloc';
import type { GpsOf } from './miles';
import { cutHoles, offMs, withoutOffTruck, type Span } from './offTruck';
import type { TimeSplit, TripDriving } from './types';

/** A closed fill-up interval as the idle sees it (`ClosedInterval`: id `<from>><to>`). */
export interface IdleInterval { id: string; fromTs: number; toTs: number }
/** The idle seconds of each slice of an interval (null: a stretch outside any closed interval); null: no track in it. */
export type IdleOf = (interval: IdleInterval | null, slices: readonly IdleSlice[]) => (number | null)[] | null;

export interface Track {
  /** Every recorded stop, linked to loads (`kind`, `loadId`) and fill-ups, engine state settled by the engine hours. */
  stops: Stop[];
  gps: GpsOf;
  /** The zone of each local date: the recorded day's, else the nearest recorded day's. */
  zone: ZoneOf;
  time(fromTs: number, toTs: number): TimeSplit;
  idle: IdleOf;
  /** The engine hours of each closed interval split into driving and idle, by interval id. */
  engine: Map<string, EngineTime>;
  /** Local dates (on the week clock) of [fromTs, toTs) with no recording at all. */
  missingDates(fromTs: number, toTs: number): string[];
  /** Mean moving speed, cruise speed, time over the target, harsh events of a span (§4.5); null: no driving in it. */
  driving(fromTs: number, toTs: number): TripDriving | null;
  /** The minute samples and driving segments of every recorded day, in time order (the trip chart, the map track). */
  samples: FactSample[];
  segments: Segment[];
  /** The last recorded instant (ms): a stop that runs to it may still be going on (the truck is still there). */
  recordedUntil: number | null;
}

export interface TrackInput {
  facts: readonly DayFacts[]; places: readonly LoadPlaces[]; fillups: readonly Fillup[];
  /** Times not in the truck (a rental car): their recording is cut out, and they count in no coverage. */
  offTruck?: readonly Span[];
}

const clip = (a: number, b: number, from: number, to: number): number => Math.max(0, Math.min(b, to) - Math.max(a, from));
const noon = (date: string): number => Date.parse(`${date}T12:00:00Z`);

/** The zone of each local date: the facts' own, else the nearest dated facts', else the week clock's. */
export function zoneOfFacts(days: readonly DayFacts[]): (date: string) => string {
  const zoned = days.filter((d) => d.tz);
  return (date) => {
    let best: DayFacts | null = null;
    for (const z of zoned) if (!best || Math.abs(noon(z.date) - noon(date)) < Math.abs(noon(best.date) - noon(date))) best = z;
    return best?.tz ?? WORK.weekZone;
  };
}

/** The track of `facts` (one set per date: the device with most rows); null without any sample or stop. */
export function trackOf(input: TrackInput): Track | null {
  const off = input.offTruck ?? [];
  const raw = factsByDate(input.facts);
  // the holes of the whole recording, cut at the times not in the truck: the jump from where the truck was left to
  // where the next one was picked up is no hole the truck moved across
  const holes = cutHoles(holesOf(raw.flatMap((d) => d.samples).sort((a, b) => a.t0 - b.t0)), off);
  const days = withoutOffTruck(raw, off);
  const samples: FactSample[] = days.flatMap((d) => d.samples).sort((a, b) => a.t0 - b.t0);
  if (!samples.length && !days.some((d) => d.stops.length)) return null;
  const steps = stepsOf(samples);
  const segments = days.flatMap((d) => d.segments).sort((a, b) => a.startTs - b.startTs);
  const zone = zoneOfFacts(days);
  const linked = linkTrip({ stops: days.flatMap((d) => d.stops), steps, fillups: input.fillups, loads: input.places, tz: zone });

  // §4.3: the engine hours of each interval with them, placed on its stops
  const byId = new Map(input.fillups.map((f) => [f.id, f]));
  const place = (id: string): [number, number] | null => { const l = byId.get(id)?.location; return l && l.lng !== null && l.lat !== null ? [l.lng, l.lat] : null; };
  const engine = new Map<string, EngineTime>();
  const settle: { fromTs: number; toTs: number; t: EngineTime }[] = [];
  for (const i of linked.intervals) {
    if (i.engineMinutes === null) continue;
    const movedMi = intervalTrack(steps, i.fromTs, i.toTs, place(i.fromFillupId), place(i.toFillupId)).movedM / M_PER_MI;
    const t = engineTime(i, segments, linked.stops, movedMi);
    if (!t) continue;
    engine.set(`${i.fromFillupId}>${i.toFillupId}`, t);
    settle.push({ fromTs: i.fromTs, toTs: i.toTs, t });
  }
  const stops = settle.length ? applyEngineHours(linked.stops, settle) : linked.stops;

  const cover = (fromTs: number, toTs: number) => coverage(samples, holes, fromTs, toTs);
  const gps: GpsOf = (fromTs, toTs) => {
    if (!(toTs > fromTs)) return null;
    const c = cover(fromTs, toTs);
    if (c.coveredS <= 0) return null;
    // the time not in the truck is no time the truck's recording should cover
    const spanS = (toTs - fromTs - offMs(off, fromTs, toTs)) / 1000;
    return { miles: (c.driveM + c.movedM) / M_PER_MI, coverage: spanS > 0 ? Math.min(1, (c.coveredS + c.parkedS) / spanS) : 1 };
  };
  const onAt = (fromTs: number, toTs: number): number => engineSeconds(stops, fromTs, toTs).on;

  const time = (fromTs: number, toTs: number): TimeSplit => {
    if (!(toTs > fromTs)) return { movingS: 0, stoppedS: 0, idleS: 0, offS: 0, unknownS: 0, unrecordedS: 0 };
    const c = cover(fromTs, toTs);
    const e = engineSeconds(stops, fromTs, toTs);
    if (c.coveredS <= 0 && e.stoppedS <= 0) return { movingS: null, stoppedS: null, idleS: null, offS: null, unknownS: null, unrecordedS: null };
    const spanS = (toTs - fromTs) / 1000;
    return { movingS: c.movingS, stoppedS: e.stoppedS, idleS: e.on, offS: e.off, unknownS: e.unknown, unrecordedS: Math.max(0, spanS - offMs(off, fromTs, toTs) / 1000 - c.coveredS - c.parkedS) };
  };

  const idle: IdleOf = (interval, slices) => {
    const from = interval?.fromTs ?? Math.min(...slices.map((s) => s.startTs));
    const to = interval?.toTs ?? Math.max(...slices.map((s) => s.endTs));
    if (!slices.length || !(to > from) || cover(from, to).coveredS <= 0) return null;
    const seen = slices.map((s) => onAt(s.startTs, s.endTs));
    const t = interval ? engine.get(interval.id) : undefined;
    if (!t) return seen; // no engine hours: what the phone sensed
    const split = slices.map((s) => { const x = time(s.startTs, s.endTs); return { ...s, unrecordedS: x.unrecordedS, unknownS: x.unknownS }; });
    const off = shareOffTrack(t.idleOffTrackS, split);
    return seen.map((s, i) => s + off[i]!);
  };

  const have = new Set(days.map((d) => d.date));
  const missingDates = (fromTs: number, toTs: number): string[] => {
    const out: string[] = [];
    for (let d = dateIn(fromTs, WORK.weekZone), last = dateIn(Math.max(fromTs, toTs - 1), WORK.weekZone); d <= last; d = addDays(d, 1)) {
      if (!have.has(d)) out.push(d);
    }
    return out;
  };

  const driving = (fromTs: number, toTs: number): TripDriving | null => drivingOf(samples, segments, fromTs, toTs);

  const ends = [...samples.map((x) => x.t1), ...stops.map((x) => x.endTs), ...segments.map((x) => x.endTs)];
  const recordedUntil = ends.length ? Math.max(...ends) : null;
  return { stops, gps, zone, time, idle, engine, missingDates, driving, samples, segments, recordedUntil };
}

/** Track over [fromTs, toTs): seconds with track (and moving), metres driven; holes inside it split into parked and moved. */
export function coverage(samples: readonly FactSample[], holes: readonly FactHole[], fromTs: number, toTs: number): { coveredS: number; movingS: number; driveM: number; parkedS: number; movedS: number; movedM: number } {
  let coveredS = 0, movingS = 0, driveM = 0, parkedS = 0, movedS = 0, movedM = 0;
  for (const s of samples) {
    if (s.t1 <= fromTs || s.t0 >= toTs) continue;
    const len = s.t1 - s.t0;
    const share = len > 0 ? clip(s.t0, s.t1, fromTs, toTs) / len : 1;
    coveredS += s.dt * share; movingS += s.mv * share; driveM += s.m * share;
  }
  for (const h of holes) {
    const c = clip(h.fromTs, h.toTs, fromTs, toTs);
    if (c <= 0) continue;
    const share = c / (h.toTs - h.fromTs);
    if (h.movedM > 0) { movedS += c / 1000; movedM += h.movedM * share; } else parkedS += c / 1000;
  }
  return { coveredS, movingS, driveM, parkedS, movedS, movedM };
}

/** Seconds of the stops inside [fromTs, toTs), and of their engine spans in each state. */
export function engineSeconds(stops: readonly Stop[], fromTs: number, toTs: number): { stoppedS: number; on: number; off: number; unknown: number } {
  const by: Record<EngineState, number> = { on: 0, off: 0, unknown: 0 };
  let stoppedS = 0;
  for (const s of stops) {
    const c = clip(s.startTs, s.endTs, fromTs, toTs);
    if (c <= 0) continue;
    stoppedS += c / 1000;
    let spanned = 0;
    for (const e of s.engineSpans) { const x = clip(e.startTs, e.endTs, fromTs, toTs); by[e.state] += x / 1000; spanned += x; }
    // a stop without spans for part of it: its own state for the rest
    if (c > spanned) by[s.engine] += (c - spanned) / 1000;
  }
  return { stoppedS, ...by };
}
