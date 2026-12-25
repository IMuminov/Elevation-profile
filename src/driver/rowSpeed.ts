// The driving of one leg: metres and moving time by context, grade, state and daylight, and the cruising minutes. Pure.
import { DRIVER } from '../config';
import type { StateShape } from '../live/stateLines';
import { stateAt } from '../live/stateLines';
import type { Segment } from '../trip/types';
import type { LngLat } from '../types';
import type { FactSample } from '../work/dayFacts';
import type { TerrainProfile } from '../work/terrainOf';
import { contextAt, type ContextInput } from './context';
import { isDay } from './sun';
import type { Moved, RowSpeed } from './types';

export const gradeGroup = (pct: number): number => {
  const i = DRIVER.gradeEdgesPct.findIndex((e) => pct < e);
  return i < 0 ? DRIVER.gradeEdgesPct.length : i;
};
export const FLAT_GROUP = gradeGroup(0);

/**
 * The mean grade (%) over `DRIVER.gradeWindowM` around distance `d` of a saved profile. Each profile point is the mean
 * of the stretch up to it, so with none inside the window the next point stands for it. Null: unknown.
 */
export function gradeAt(p: TerrainProfile, d: number): number | null {
  const half = DRIVER.gradeWindowM / 2;
  let sum = 0, n = 0, next: number | null = null;
  for (let i = 0; i < p.d.length; i++) {
    const x = p.d[i]!, g = p.g[i]!;
    if (x >= d && next === null) next = g;
    if (x >= d - half && x <= d + half && Number.isFinite(g)) { sum += g; n++; }
    if (x > d + half) break;
  }
  return n ? sum / n : next !== null && Number.isFinite(next) ? next : null;
}

export interface SpeedInput {
  /** The leg's samples, in time order. */ samples: readonly FactSample[];
  segments: readonly Segment[];
  context: ContextInput;
  profile: TerrainProfile | null;
  states: StateShape[] | null;
}

const none = (): Moved => ({ distanceM: 0, movingS: 0 });
const add = (to: Moved, s: FactSample): void => { to.distanceM += s.m; to.movingS += s.mv; };

export function rowSpeed(i: SpeedInput): RowSpeed & { daySeconds: number; nightSeconds: number } {
  const out = {
    all: none(), context: { facility: none(), urban: none(), open: none() }, highway: none(), other: none(),
    grade: i.profile ? Array.from({ length: DRIVER.gradeEdgesPct.length + 1 }, none) : null,
    cruise: [] as { v: number; movingS: number }[], cruiseFlat: !!i.profile,
    byState: {} as Record<string, Moved>, day: none(), night: none(), daySeconds: 0, nightSeconds: 0,
  };
  const total = i.samples.reduce((a, s) => a + s.m, 0);
  const length = i.profile?.d[i.profile.d.length - 1] ?? 0;
  let driven = 0, state: string | null = null, seg = 0;
  for (const s of i.samples) {
    const mid = driven + s.m / 2;
    driven += s.m;
    const at: LngLat = [s.lng, s.lat];
    const day = isDay(s.t0, at);
    if (day) out.daySeconds += s.dt; else out.nightSeconds += s.dt;
    if (!(s.mv > 0)) continue;
    add(out.all, s);
    add(day ? out.day : out.night, s);
    const ctx = contextAt(at, i.context);
    add(out.context[ctx], s);
    if (i.states) {
      state = stateAt(i.states, s.lng, s.lat, state);
      if (state) add((out.byState[state] ??= none()), s);
    }
    const t = (s.t0 + s.t1) / 2;
    while (seg < i.segments.length - 1 && i.segments[seg]!.endTs <= t) seg++;
    const g = i.segments[seg];
    const mode = g && g.startTs <= t && g.endTs > t ? g.mode : null;
    // the profile's own distance runs a little differently from the odometer's: by share of the leg
    const grade = i.profile && total > 0 ? gradeAt(i.profile, (mid / total) * length) : null;
    if (ctx === 'open') {
      add(mode === 'cruise' || mode === 'highway-slow' ? out.highway : out.other, s);
      if (grade !== null) add(out.grade![gradeGroup(grade)]!, s);
    }
    if (mode === 'cruise' && (!i.profile || (grade !== null && Math.abs(grade) <= DRIVER.flatPct))) out.cruise.push({ v: s.m / s.mv, movingS: s.mv });
  }
  return out;
}
