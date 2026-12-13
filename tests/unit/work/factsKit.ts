// Made-up day facts from a plain timeline (tests only): the truck drives east along one latitude and stops; each stop
// has engine spans. Samples are a minute long while driving and while standing with the engine on or unknown; with
// the engine off the logger records nothing (a hole at one place: parked). Facts are cut at local midnight on the
// clock of the zone in force, like the Trip Logger's days. Everything is made up.
import { dateIn } from '../../../src/work/clock';
import { holesOf, type DayFacts, type FactSample } from '../../../src/work/dayFacts';
import { stopKind } from '../../../src/trip/stops';
import type { EngineSpan, EngineState, Segment, Stop } from '../../../src/trip/types';
import { haversine } from '../../../src/util/geo';
import { wallToEpoch } from '../../../src/loads/time';

/** Drive to longitude `to` until `until`; or stand until `until` with engine spans `[state, until]` (default: on). */
export type Leg = { drive: number; until: string } | { stand: true; until: string; engine?: [EngineState, string][] };

export interface Timeline {
  device?: string;
  start: string; lng: number; lat: number;
  /** [from ISO, zone]: the zone in force from that instant (the first applies from the start). */
  zones: [string, string][];
  legs: Leg[];
  /** Local dates with no facts (the phone recorded nothing). */
  skip?: string[];
}

const T = (iso: string): number => Date.parse(iso);
const MIN = 60_000;

export function buildFacts(tl: Timeline): DayFacts[] {
  const zones = tl.zones.map(([from, z]) => [T(from), z] as const).sort((a, b) => a[0] - b[0]);
  const zoneAt = (ts: number): string => { let z = zones[0]![1]; for (const [from, x] of zones) if (ts >= from) z = x; return z; };
  const dateOf = (ts: number): string => dateIn(ts, zoneAt(ts));
  const midnightAfter = (ts: number): number => { const z = zoneAt(ts); const d = dateIn(ts, z); return wallToEpoch(nextDate(d), 0, z); };

  const samples: FactSample[] = [];
  const segments: Segment[] = [];
  const stops: Stop[] = [];
  let t = T(tl.start), lng = tl.lng;
  const lat = tl.lat;
  const sample = (t0: number, t1: number, lng0: number, lng1: number, moving: boolean): void => {
    const m = moving ? haversine([lng0, lat], [lng1, lat]) : 0;
    const dt = (t1 - t0) / 1000;
    samples.push({ t0, t1, dt, mv: moving ? dt : 0, m, d: m, lng: lng1, lat, v: m / dt });
  };
  for (const leg of tl.legs) {
    const end = T(leg.until);
    if ('drive' in leg) {
      const from = lng, total = end - t;
      for (let a = t; a < end; a += MIN) {
        const b = Math.min(end, a + MIN);
        sample(a, b, from + ((leg.drive - from) * (a - t)) / total, from + ((leg.drive - from) * (b - t)) / total, true);
      }
      for (let a = t; a < end; a += 10 * MIN) {
        const b = Math.min(end, a + 10 * MIN);
        const d = haversine([from + ((leg.drive - from) * (a - t)) / total, lat], [from + ((leg.drive - from) * (b - t)) / total, lat]);
        segments.push({ startTs: a, endTs: b, mode: 'cruise', distanceM: d, movingS: (b - a) / 1000, windows: Math.round((b - a) / MIN), meanSpeedMps: d / ((b - a) / 1000), posAccelJPerKg: 0, harshEvents: 0 });
      }
      lng = leg.drive;
    } else {
      const spans: EngineSpan[] = [];
      let s = t;
      for (const [state, until] of leg.engine ?? [['on', leg.until]]) { spans.push({ startTs: s, endTs: T(until), state }); s = T(until); }
      for (const e of spans) if (e.state !== 'off') for (let a = e.startTs; a < e.endTs; a += MIN) sample(a, Math.min(e.endTs, a + MIN), lng, lng, false);
      // the Trip Logger's days end at local midnight: a stop over it is two stops (joined again by `linkTrip`)
      for (let a = t; a < end;) {
        const b = Math.min(end, midnightAfter(a));
        const part = spans.map((e) => ({ ...e, startTs: Math.max(e.startTs, a), endTs: Math.min(e.endTs, b) })).filter((e) => e.endTs > e.startTs);
        const sum = (k: EngineState): number => part.filter((e) => e.state === k).reduce((x, e) => x + (e.endTs - e.startTs) / 1000, 0);
        const onS = sum('on'), offS = sum('off'), unknownS = sum('unknown'), all = onS + offS + unknownS;
        stops.push({ startTs: a, endTs: b, lng, lat, kind: stopKind(a, b), engine: onS * 2 > all ? 'on' : offS * 2 > all ? 'off' : 'unknown', engineSource: 'sensor', engineSpans: part, onS, offS, unknownS });
        a = b;
      }
    }
    t = end;
  }
  const by = new Map<string, DayFacts>();
  const day = (ts: number): DayFacts => {
    const date = dateOf(ts);
    let f = by.get(date);
    if (!f) { f = { v: 1, date, deviceId: tl.device ?? 'TEST-PHONE', tz: zoneAt(ts), rows: 0, madeAt: 0, stops: [], segments: [], holes: [], samples: [] }; by.set(date, f); }
    return f;
  };
  for (const s of samples) { const f = day(s.t0); f.samples.push(s); f.rows += Math.round(s.dt); }
  for (const s of segments) day(s.startTs).segments.push(s);
  for (const s of stops) day(s.startTs).stops.push(s);
  const skip = new Set(tl.skip ?? []);
  return [...by.values()].filter((f) => !skip.has(f.date)).map((f) => ({ ...f, holes: holesOf(f.samples) })).sort((a, b) => a.date.localeCompare(b.date));
}

const nextDate = (d: string): string => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** Degrees of longitude along latitude `lat` for `miles` (made-up straight roads). */
export const lngFor = (miles: number, lat: number): number => (miles * 1609.344) / (111_320 * Math.cos((lat * Math.PI) / 180));
