// Day facts (docs/WEEKS_TRIPS_PLAN.md §5.1): a digest of one recorded day, tens of kilobytes where the raw day is
// megabytes, and enough for the four moments, the phases, the gaps, the miles, the time and the idle of every trip.
// Made once per day from the raw day (`factsOf`), kept in IndexedDB (`factsStore.ts`), read back with `parseFacts`.
// The minute samples are the day's steps (`buildSteps`) summed per minute: each is a run of steps with no hole inside,
// so the holes between samples are the holes of the track, and `intervalTrack` reads samples as it reads steps. Pure.
import { WORK } from '../config';
import { intervalTrack } from '../trip/intervalTrack';
import type { Step } from '../trip/steps';
import type { DayData } from '../trip/tripData';
import type { DriveMode, EngineSpan, EngineState, Segment, Stop, StopKind } from '../trip/types';
import { haversine } from '../util/geo';

/** About a minute of track: steps with no hole between them. */
export interface FactSample {
  /** First and last fix (ms). */ t0: number; t1: number;
  /** Seconds with track (the steps' `dt`), and of them moving. */ dt: number; mv: number;
  /** Metres driven (Σ `driveM`). */ m: number;
  /** Straight line from the first fix to the last (m): how far the sample's first fix can be from its last. */ d: number;
  /** The last fix. */ lng: number; lat: number;
  /** Mean GPS speed over the sample (m/s). */ v: number;
}
/** A hole in the track between two samples; `movedM` 0: the truck stood where it was (parked, logger off). */
export interface FactHole { fromTs: number; toTs: number; movedM: number }

export interface DayFacts {
  v: 1;
  date: string; deviceId: string; tz: string | null;
  /** Rows of the raw day the facts were made from (the bot's count when it was read): more on the bot later means read again. */
  rows: number;
  madeAt: number;
  stops: Stop[]; segments: Segment[]; holes: FactHole[]; samples: FactSample[];
}

export const factsKey = (deviceId: string, date: string): string => `facts:${deviceId}:${date}`;

const r1 = (x: number): number => Math.round(x * 10) / 10;
const r5 = (x: number): number => Math.round(x * 1e5) / 1e5;

/** The steps summed into samples of at most `sampleS` seconds; a hole always starts a new sample. */
export function samplesOf(steps: readonly Step[], sampleS: number = WORK.pipeline.sampleS): FactSample[] {
  const out: FactSample[] = [];
  let cur: (FactSample & { lng0: number; lat0: number; vs: number }) | null = null;
  const close = (): void => {
    if (!cur) return;
    const { lng0, lat0, vs, ...s } = cur;
    out.push({ ...s, d: r1(Math.max(s.d, haversine([lng0, lat0], [s.lng, s.lat]))), dt: r1(s.dt), mv: r1(s.mv), m: r1(s.m), lng: r5(s.lng), lat: r5(s.lat), v: r1(s.dt > 0 ? vs / s.dt : 0) });
    cur = null;
  };
  for (const s of [...steps].sort((a, b) => a.t0 - b.t0)) {
    if (cur && (s.t0 !== cur.t1 || s.t1 - cur.t0 > sampleS * 1000)) close();
    if (!cur) {
      // the first step's earlier fix is not kept: its distance stands in for it
      cur = { t0: s.t0, t1: s.t1, dt: s.dt, mv: s.moving ? s.dt : 0, m: s.driveM, d: s.distM, lng: s.lng, lat: s.lat, v: 0, lng0: s.lng, lat0: s.lat, vs: s.speedMps * s.dt };
      continue;
    }
    cur.t1 = s.t1; cur.dt += s.dt; cur.m += s.driveM; cur.lng = s.lng; cur.lat = s.lat; cur.vs += s.speedMps * s.dt;
    if (s.moving) cur.mv += s.dt;
    cur.d = Math.max(cur.d, s.distM + haversine([cur.lng0, cur.lat0], [s.lng, s.lat]));
  }
  close();
  return out;
}

/** Samples read as steps (for `intervalTrack`, `linkTrip`, `gpsFromSteps`), in time order. */
export function stepsOf(samples: readonly FactSample[]): Step[] {
  return [...samples].sort((a, b) => a.t0 - b.t0).map((s) => ({
    t0: s.t0, t1: s.t1, dt: s.dt, distM: s.d, speedMps: s.v, moving: s.mv > 0, driveM: s.m, lng: s.lng, lat: s.lat,
  }));
}

/** The holes between samples, with how far the truck moved across each (0 when it stood: `intervalTrack`'s rule). */
export function holesOf(samples: readonly FactSample[]): FactHole[] {
  const steps = stepsOf(samples);
  const out: FactHole[] = [];
  for (let i = 1; i < steps.length; i++) {
    const a = steps[i - 1]!, b = steps[i]!;
    if (b.t0 <= a.t1) continue;
    const t = intervalTrack([a, b], a.t0 - 1, b.t1, null, null);
    out.push({ fromTs: a.t1, toTs: b.t0, movedM: r1(t.movedM) });
  }
  return out;
}

/** The facts of one prepared day. Too big (over `WORK.facts.maxBytes` as JSON): the samples are made longer until it fits. */
export function factsOf(d: DayData, madeAt: number = Date.now()): DayFacts {
  const { day, analysis } = d;
  let sampleS: number = WORK.pipeline.sampleS;
  let samples = samplesOf(d.steps, sampleS);
  const base = {
    v: 1 as const, date: day.date, deviceId: day.deviceId, tz: day.tz, rows: day.points.length, madeAt,
    stops: analysis.stops.map(cleanStop), segments: analysis.segments.map(cleanSegment),
  };
  let facts: DayFacts = { ...base, holes: holesOf(samples), samples };
  while (JSON.stringify(facts).length > WORK.facts.maxBytes && sampleS < 3600) {
    sampleS *= 2;
    samples = samplesOf(d.steps, sampleS);
    facts = { ...base, holes: holesOf(samples), samples };
  }
  return facts;
}

function cleanStop(s: Stop): Stop {
  const out: Stop = {
    startTs: s.startTs, endTs: s.endTs, lng: r5(s.lng), lat: r5(s.lat), kind: s.kind, engine: s.engine, engineSource: s.engineSource,
    engineSpans: s.engineSpans.map((e) => ({ startTs: e.startTs, endTs: e.endTs, state: e.state })), onS: r1(s.onS), offS: r1(s.offS), unknownS: r1(s.unknownS),
  };
  return out;
}
const cleanSegment = (s: Segment): Segment => ({
  startTs: s.startTs, endTs: s.endTs, mode: s.mode, distanceM: r1(s.distanceM), movingS: r1(s.movingS), windows: s.windows,
  meanSpeedMps: r1(s.meanSpeedMps), posAccelJPerKg: r1(s.posAccelJPerKg), harshEvents: s.harshEvents,
});

// ---- reading a stored copy back: known fields only, each checked ----
type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const STOP_KINDS: readonly StopKind[] = ['pickup', 'delivery', 'fuel', 'rest', 'traffic', 'weigh', 'unknown'];
const STATES: readonly EngineState[] = ['on', 'off', 'unknown'];
const SOURCES: readonly Stop['engineSource'][] = ['label', 'sensor', 'heuristic', 'hours'];
const MODES: readonly DriveMode[] = ['cruise', 'highway-slow', 'city', 'creep'];
const oneOf = <T extends string>(xs: readonly T[], x: unknown): T | null => (xs as readonly unknown[]).includes(x) ? (x as T) : null;

/** Each field of `keys` a finite number, or null. */
function nums<K extends string>(o: Obj, keys: readonly K[]): Record<K, number> | null {
  const out = {} as Record<K, number>;
  for (const k of keys) { const v = num(o[k]); if (v === null) return null; out[k] = v; }
  return out;
}
function list<T>(x: unknown, each: (o: Obj) => T | null): T[] | null {
  if (!Array.isArray(x)) return null;
  const out: T[] = [];
  for (const o of x) { const v = isObj(o) ? each(o) : null; if (v === null) return null; out.push(v); }
  return out;
}
const span = (o: Obj): EngineSpan | null => {
  const n = nums(o, ['startTs', 'endTs']), state = oneOf(STATES, o.state);
  return n && state ? { ...n, state } : null;
};
function stopOf(o: Obj): Stop | null {
  const n = nums(o, ['startTs', 'endTs', 'lng', 'lat', 'onS', 'offS', 'unknownS']);
  const kind = oneOf(STOP_KINDS, o.kind), engine = oneOf(STATES, o.engine), engineSource = oneOf(SOURCES, o.engineSource);
  const engineSpans = list(o.engineSpans, span);
  return n && kind && engine && engineSource && engineSpans ? { ...n, kind, engine, engineSource, engineSpans } : null;
}
function segmentOf(o: Obj): Segment | null {
  const n = nums(o, ['startTs', 'endTs', 'distanceM', 'movingS', 'windows', 'meanSpeedMps', 'posAccelJPerKg', 'harshEvents']);
  const mode = oneOf(MODES, o.mode);
  return n && mode ? { ...n, mode } : null;
}
const holeOf = (o: Obj): FactHole | null => nums(o, ['fromTs', 'toTs', 'movedM']);
const sampleOf = (o: Obj): FactSample | null => nums(o, ['t0', 't1', 'dt', 'mv', 'm', 'd', 'lng', 'lat', 'v']);

/** A stored copy back as `DayFacts`; null when it is not facts of this version (made again then). */
export function parseFacts(x: unknown): DayFacts | null {
  if (!isObj(x) || x.v !== WORK.facts.version) return null;
  if (typeof x.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x.date) || typeof x.deviceId !== 'string' || !x.deviceId) return null;
  const tz = typeof x.tz === 'string' ? x.tz : x.tz === null ? null : undefined;
  const n = nums(x, ['rows', 'madeAt']);
  const stops = list(x.stops, stopOf), segments = list(x.segments, segmentOf), holes = list(x.holes, holeOf), samples = list(x.samples, sampleOf);
  if (tz === undefined || !n || !stops || !segments || !holes || !samples) return null;
  return { v: 1, date: x.date, deviceId: x.deviceId, tz, rows: n.rows, madeAt: n.madeAt, stops, segments, holes, samples };
}

/** One set of facts per local date: the device with the most rows that day. In date order. */
export function factsByDate(all: readonly DayFacts[]): DayFacts[] {
  const best = new Map<string, DayFacts>();
  for (const f of all) { const b = best.get(f.date); if (!b || f.rows > b.rows) best.set(f.date, f); }
  return [...best.values()].sort((a, b) => a.date.localeCompare(b.date));
}
