// Pulling away: how long the truck takes from standing to 50 mph (Log → Driving), read off the second-by-second GPS
// speeds of a recorded day. Only runs up in one go count: a light or traffic on the way makes no launch. Pure.
import { HABITS } from '../config';
import type { TrackPoint } from '../trip/types';
import { MPS_PER_MPH } from '../truck/config';

export function launchesOf(points: readonly Pick<TrackPoint, 'ts' | 'speedMps'>[], c = HABITS.launch): number[] {
  const goal = c.mph * MPS_PER_MPH, dip = c.dipMph * MPS_PER_MPH;
  const out: number[] = [];
  let from: number | null = null, top = 0, prev: { ts: number; v: number } | null = null;
  for (const p of points) {
    const v = p.speedMps;
    if (v === null) continue;
    if (prev && p.ts - prev.ts > c.gapMs) from = null;
    if (v <= c.stillMps) { from = p.ts; top = 0; }
    else if (from !== null) {
      if (v < top - dip || p.ts - from > c.maxS * 1000) from = null;
      else if (v >= goal) {
        const a = prev && prev.v < goal ? prev.ts + ((p.ts - prev.ts) * (goal - prev.v)) / (v - prev.v) : p.ts;
        out.push(Math.round((a - from) / 100) / 10);
        from = null;
      }
      top = Math.max(top, v);
    }
    prev = { ts: p.ts, v };
  }
  return out;
}
