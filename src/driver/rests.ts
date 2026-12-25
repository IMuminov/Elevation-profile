// Long rests (a stop of 6 h or more anywhere): how much driving comes before one, how long it lasts, when it starts.
import { DRIVER } from '../config';
import { lastAt, weightedMedian, type Stay } from '../habits/days';
import { clockS, medianClock } from '../habits/usual';
import type { FactHole, FactSample } from '../work/dayFacts';
import { isPushing } from './bands';
import { weightOfAge } from './stats';
import type { LongRest, RestHabits, Row } from './types';

export interface RestLog {
  /** Every long rest on record, in time order. */ rests: LongRest[];
  /** The longest driving without a long rest seen up to `ts` (s). */ restFreeMaxUpTo(ts: number): number;
}

export function restLog(stays: readonly Stay[], samples: readonly FactSample[], holes: readonly FactHole[], zoneAt: (ts: number) => string | null): RestLog {
  const long = stays.filter((s) => (s.endTs - s.startTs) / 1000 >= DRIVER.longRestS);
  const moving: number[] = [];
  for (const s of samples) moving.push((moving[moving.length - 1] ?? 0) + s.mv);
  const movingTo = (ts: number): number => moving[lastAt(samples, ts - 1)] ?? 0;
  const broken = holes.filter((h) => h.movedM > DRIVER.paceHoleM);
  const whole = (a: number, b: number): boolean => !broken.some((h) => h.toTs > a && h.fromTs < b);
  const rests = long.map((s, i): LongRest => {
    const before = long[i - 1];
    const tz = zoneAt(s.startTs);
    return {
      startTs: s.startTs, lengthS: (s.endTs - s.startTs) / 1000, startClockS: clockS(s.startTs, tz),
      driveBeforeS: before && whole(before.endTs, s.startTs) ? movingTo(s.startTs) - movingTo(before.endTs) : null,
    };
  });
  // runs of driving: cut at every long rest and at every hole the truck moved across
  const cuts = [...long.map((s) => [s.startTs, s.endTs]), ...broken.map((h) => [h.fromTs, h.toTs])].sort((a, b) => a[0]! - b[0]!);
  const best: { ts: number; maxS: number }[] = [];
  let run = 0, max = 0, c = 0;
  for (const s of samples) {
    while (c < cuts.length && cuts[c]![0]! <= s.t0) { run = 0; c++; }
    run += s.mv;
    if (run > max) { max = run; best.push({ ts: s.t1, maxS: max }); }
  }
  return { rests, restFreeMaxUpTo: (ts) => { let m = 0; for (const b of best) { if (b.ts > ts) break; m = b.maxS; } return m; } };
}

export function learnRests(rows: readonly Row[], now: number): RestHabits {
  const all = rows.flatMap((r) => r.rests.map((x) => ({ ...x, w: weightOfAge(r.endTs, now), pushing: isPushing(r.band) })));
  const longestRestFreeS = rows.reduce((a, r) => Math.max(a, r.restFreeMaxS), 0);
  const none = { count: all.length, driveBeforeS: null, lengthS: null, includesRelaxed: false, startClockS: null, longestRestFreeS };
  if (all.length < DRIVER.minLoads) return none;
  const known = all.flatMap((x) => (x.driveBeforeS === null ? [] : [{ v: x.driveBeforeS, w: x.w }]));
  const pushed = all.filter((x) => x.pushing);
  const lengths = pushed.length >= DRIVER.minLoads ? pushed : all;
  return {
    ...none,
    driveBeforeS: known.length >= DRIVER.minLoads ? weightedMedian(known) : null,
    lengthS: weightedMedian(lengths.map((x) => ({ v: x.lengthS, w: x.w }))),
    includesRelaxed: lengths === all,
    startClockS: medianClock(all.map((x) => x.startClockS)),
  };
}
