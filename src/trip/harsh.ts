// Harsh braking, acceleration and cornering (PLAN Part 4.5, pure), on the 1 s mean accelerations: per-sample
// extremes are mostly road bumps (DECISIONS 2026-12-11).
import { TRIP } from '../config';
import { M_PER_MILE } from '../truck/config';
import type { HarshEvent, HarshKind, MotionSample, TrackPoint } from './types';

/** GPS speed (m/s) at `ts` from the nearest fix within `fixReachS`, or null. */
function speedNear(points: readonly TrackPoint[], ts: number): number | null {
  let lo = 0, hi = points.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (points[m]!.ts < ts) lo = m + 1; else hi = m; }
  let best: TrackPoint | null = null;
  for (const p of [points[lo - 1], points[lo]]) if (p && (!best || Math.abs(p.ts - ts) < Math.abs(best.ts - ts))) best = p;
  return best && Math.abs(best.ts - ts) <= TRIP.harsh.fixReachS * 1000 ? best.speedMps : null;
}

const kindOf = (r: MotionSample): { kind: HarshKind; peak: number } | null => {
  const H = TRIP.harsh;
  if (r.long !== null && r.long <= H.brakeMps2) return { kind: 'brake', peak: r.long };
  if (r.long !== null && r.long >= H.accelMps2) return { kind: 'accel', peak: r.long };
  if (r.lat !== null && Math.abs(r.lat) >= H.lateralMps2) return { kind: 'corner', peak: r.lat };
  return null;
};

/** Events while the truck moves and the phone is not handled; rows of one kind within `mergeS` are one event. */
export function harshEvents(motion: readonly MotionSample[], points: readonly TrackPoint[]): HarshEvent[] {
  const out: HarshEvent[] = [];
  const lastEvent = new Map<HarshKind, HarshEvent>();
  const lastTs = new Map<HarshKind, number>();
  for (const r of motion) {
    if (r.handled === true) continue;
    const k = kindOf(r);
    if (!k) continue;
    const v = speedNear(points, r.ts);
    if (v === null || v < TRIP.harsh.minTruckMps) continue;
    const prev = lastTs.get(k.kind);
    lastTs.set(k.kind, r.ts);
    const open = lastEvent.get(k.kind);
    if (prev !== undefined && open && r.ts - prev <= TRIP.harsh.mergeS * 1000) {
      if (Math.abs(k.peak) > Math.abs(open.peakMps2)) open.peakMps2 = k.peak;
    } else {
      const e: HarshEvent = { ts: r.ts, kind: k.kind, peakMps2: k.peak };
      out.push(e);
      lastEvent.set(k.kind, e);
    }
  }
  return out.sort((a, b) => a.ts - b.ts);
}

export const per100Miles = (count: number, distanceM: number): number | null =>
  distanceM > 0 ? (count / (distanceM / M_PER_MILE)) * 100 : null;
