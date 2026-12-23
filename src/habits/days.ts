// The recorded days as driving days (Log → Driving): from one long rest to the next, cut into driving, stops (the truck
// standing `HABITS.stopMinS` or more) and times that were not recorded. A traffic light or a short wait is part of the
// driving. Pure.
import { HABITS } from '../config';
import { MPS_PER_MPH } from '../truck/config';
import { factsByDate, holesOf, type DayFacts, type FactSample } from '../work/dayFacts';

export type PartKind = 'drive' | 'stop' | 'gap';
export interface HabitPart {
  kind: PartKind; startTs: number; endTs: number;
  /** Where the truck stood (stops only). */ lng?: number; lat?: number;
  /** Driving next to a time that was not recorded: longer than it looks, so in no average. */ cut?: boolean;
}
export interface HabitDay {
  startTs: number; endTs: number; tz: string | null;
  parts: HabitPart[];
  driveS: number; longestS: number;
  /** The rest that ends the day has not come yet. */ open: boolean;
  /** The middle highway speed (GPS mph) and the share of the highway time at `HABITS.fastMph` or more; null: no highway. */
  speedMph: number | null; fastShare: number | null;
  /** Seconds on the highway. */ highwayS: number;
  samples: FactSample[];
}
/** The truck standing somewhere, nights too. */
export interface Stay { startTs: number; endTs: number; lng: number; lat: number }

const secs = (x: { startTs: number; endTs: number }): number => (x.endTs - x.startTs) / 1000;

/** The value in the middle by weight; null for none. */
export function weightedMedian(xs: readonly { v: number; w: number }[]): number | null {
  const s = xs.filter((x) => x.w > 0).sort((a, b) => a.v - b.v);
  const half = s.reduce((a, x) => a + x.w, 0) / 2;
  let sum = 0;
  for (const x of s) { sum += x.w; if (sum >= half) return x.v; }
  return null;
}

export function highwaySpeed(samples: readonly FactSample[]): { speedMph: number | null; fastShare: number | null; highwayS: number } {
  const hw = samples.filter((s) => s.mv > 0).map((s) => ({ v: s.m / s.mv / MPS_PER_MPH, w: s.mv })).filter((x) => x.v >= HABITS.highwayMph);
  const all = hw.reduce((a, x) => a + x.w, 0);
  const fast = hw.reduce((a, x) => a + (Math.round(x.v) >= HABITS.fastMph ? x.w : 0), 0);
  return { speedMph: weightedMedian(hw), fastShare: all > 0 ? fast / all : null, highwayS: all };
}

/** Every time the truck stood, with the short moves inside a yard taken as part of it. */
function staysOf(facts: readonly DayFacts[], samples: readonly FactSample[], stood: readonly { fromTs: number; toTs: number }[]): Stay[] {
  const at = (ts: number): FactSample | undefined => samples[lastAt(samples, ts)];
  const raw: Stay[] = facts.flatMap((f) => f.stops.map((s) => ({ startTs: s.startTs, endTs: s.endTs, lng: s.lng, lat: s.lat })));
  for (const h of stood) { const s = at(h.fromTs); if (s) raw.push({ startTs: h.fromTs, endTs: h.toTs, lng: s.lng, lat: s.lat }); }
  raw.sort((a, b) => a.startTs - b.startTs || b.endTs - a.endTs);
  // metres driven up to each sample's end
  const cum: number[] = [];
  for (const s of samples) cum.push((cum[cum.length - 1] ?? 0) + s.m);
  const driven = (a: number, b: number): number => (cum[lastAt(samples, b)] ?? 0) - (cum[lastAt(samples, a)] ?? 0);
  const out: Stay[] = [];
  for (const s of raw) {
    const p = out[out.length - 1];
    const long = (x: Stay): boolean => secs(x) >= HABITS.stopMinS;
    if (p && (s.startTs <= p.endTs || ((long(p) || long(s)) && driven(p.endTs, s.startTs) <= HABITS.yardM && (s.startTs - p.endTs) / 1000 < HABITS.stopMinS))) {
      if (secs(s) > secs(p)) { p.lng = s.lng; p.lat = s.lat; } // the place is where it stood longest
      p.endTs = Math.max(p.endTs, s.endTs);
    } else out.push({ ...s });
  }
  return out.filter((s) => secs(s) >= HABITS.stopMinS);
}

/** Index of the last sample that began at or before `ts`; -1 before the first. */
export function lastAt(samples: readonly FactSample[], ts: number): number {
  let lo = 0, hi = samples.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (samples[m]!.t0 <= ts) lo = m + 1; else hi = m; }
  return lo - 1;
}

/** The driving days in time order, and every stay. `now` tells whether the last day is still going. */
export function habitDays(all: readonly DayFacts[], now: number): { days: HabitDay[]; stays: Stay[] } {
  const facts = factsByDate(all);
  const samples = facts.flatMap((f) => f.samples).sort((a, b) => a.t0 - b.t0);
  const first = samples[0], last = samples[samples.length - 1];
  if (!first || !last) return { days: [], stays: [] };
  const holes = holesOf(samples);
  const stays = staysOf(facts, samples, holes.filter((h) => h.movedM === 0));
  const tzAt = (ts: number): string | null => { let tz = facts[0]!.tz; for (const f of facts) { const s = f.samples[0]; if (s && s.t0 <= ts) tz = f.tz; } return tz; };

  // stops and unrecorded times in order, driving in what is left between them
  const breaks: HabitPart[] = [
    ...stays.map((s) => ({ kind: 'stop' as const, ...s })),
    ...holes.filter((h) => h.movedM > 0 && h.toTs - h.fromTs > HABITS.gapMinS * 1000).map((h) => ({ kind: 'gap' as const, startTs: h.fromTs, endTs: h.toTs })),
  ].sort((a, b) => a.startTs - b.startTs);
  const parts: HabitPart[] = [];
  let t = first.t0;
  const drive = (to: number): void => { if (to > t) parts.push({ kind: 'drive', startTs: t, endTs: to }); };
  for (const b of breaks) {
    if (b.endTs <= t) continue;
    drive(b.startTs);
    parts.push({ ...b, startTs: Math.max(b.startTs, t) });
    t = b.endTs;
  }
  drive(last.t1);
  parts.forEach((p, i) => { if (p.kind === 'drive' && (parts[i - 1]?.kind === 'gap' || parts[i + 1]?.kind === 'gap')) p.cut = true; });

  const days: HabitDay[] = [];
  const close = (run: HabitPart[], open: boolean): void => {
    const a = run.findIndex((p) => p.kind === 'drive');
    if (a < 0) return;
    let z = run.length;
    while (run[z - 1]!.kind !== 'drive') z--;
    const kept = run.slice(a, z), drives = kept.filter((p) => p.kind === 'drive').map(secs);
    const driveS = drives.reduce((x, y) => x + y, 0);
    if (driveS < HABITS.dayMinS) return;
    const startTs = kept[0]!.startTs, endTs = kept[kept.length - 1]!.endTs;
    const inside = samples.slice(Math.max(0, lastAt(samples, startTs)), lastAt(samples, endTs) + 1);
    days.push({ startTs, endTs, tz: tzAt(startTs), parts: kept, driveS, longestS: Math.max(...drives), open, ...highwaySpeed(inside), samples: inside });
  };
  let run: HabitPart[] = [];
  for (const p of parts) {
    if (p.kind !== 'drive' && secs(p) >= HABITS.restMinS) { close(run, false); run = []; } else run.push(p);
  }
  // after the last fix the truck may simply be parked with the logger off
  const tail = run[run.length - 1];
  const idleFrom = tail && tail.kind !== 'drive' ? tail.startTs : last.t1;
  close(run, now - idleFrom < HABITS.restMinS * 1000);
  return { days, stays };
}
