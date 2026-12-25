// Short halts beside the highway, too brief for the stop finder: found in the minute samples by the highway speed on
// both sides. Position and speed cannot tell a shoulder from a drive-through rest area or a standstill in traffic. Pure.
import { DRIVER } from '../config';
import { MPS_PER_MPH } from '../truck/config';
import { lastAt } from '../habits/days';
import type { Stop } from '../trip/types';
import type { LngLat } from '../types';
import type { FactSample } from '../work/dayFacts';
import { haversine } from '../util/geo';
import type { QuickStop } from './types';

/** The samples whose middle lies in [from, to); `samples` in time order. */
export function samplesBetween(samples: readonly FactSample[], from: number, to: number): FactSample[] {
  const out: FactSample[] = [];
  for (let i = Math.max(0, lastAt(samples, from)); i < samples.length && samples[i]!.t0 < to; i++) {
    const s = samples[i]!, mid = (s.t0 + s.t1) / 2;
    if (mid >= from && mid < to) out.push(s);
  }
  return out;
}

const Q = DRIVER.quick;
interface Halt { startTs: number; endTs: number; lengthS: number; at: LngLat }

/** Runs of back-to-back samples with standing seconds in them, and the recorded stops of 3 to 20 minutes. */
function halts(samples: readonly FactSample[], stops: readonly Stop[]): Halt[] {
  const fromStops: Halt[] = stops.map((s) => ({ startTs: s.startTs, endTs: s.endTs, lengthS: (s.endTs - s.startTs) / 1000, at: [s.lng, s.lat] as LngLat }))
    .filter((h) => h.lengthS >= Q.stopMinS && h.lengthS <= Q.maxS);
  const runs: Halt[] = [];
  let cur: Halt | null = null;
  for (const s of samples) {
    const standing = s.dt - s.mv;
    if (standing <= 0) { cur = null; continue; }
    if (cur && s.t0 - cur.endTs <= 1000) { cur.endTs = s.t1; cur.lengthS += standing; }
    else runs.push((cur = { startTs: s.t0, endTs: s.t1, lengthS: standing, at: [s.lng, s.lat] }));
  }
  const free = runs.filter((r) => r.lengthS >= Q.minS && r.lengthS <= Q.maxS && !stops.some((s) => s.startTs < r.endTs && s.endTs > r.startTs));
  return [...fromStops, ...free].sort((a, b) => a.startTs - b.startTs);
}

const fast = (s: FactSample): boolean => s.v >= Q.speedMph * MPS_PER_MPH;

/**
 * The quick stops of [from, to). `samples` in time order; `near`: pins and listed truck stops with the radius that rules
 * a halt out.
 */
export function quickStops(samples: readonly FactSample[], stops: readonly Stop[], from: number, to: number, near: readonly { at: LngLat; radiusM: number }[]): QuickStop[] {
  const inside = samplesBetween(samples, from, to);
  return halts(inside, stops.filter((s) => s.startTs >= from && s.endTs <= to)).filter((h) => {
    const i = lastAt(inside, h.startTs - 1);
    const before = inside.slice(Math.max(0, i - Q.edgeSamples + 1), i + 1).filter((s) => h.startTs - s.t1 <= Q.edgeS * 1000);
    const after = inside.filter((s) => s.t1 > h.endTs + 1000).slice(0, Q.edgeSamples).filter((s) => s.t0 - h.endTs <= Q.edgeS * 1000);
    return before.some(fast) && after.some(fast) && !near.some((n) => haversine(n.at, h.at) <= n.radiusM);
  });
}
