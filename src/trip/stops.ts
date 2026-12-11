// Stay-point detection (PLAN Part 4.1, pure): where the truck stood still. Engine state is added by engine.ts.
import { TRIP } from '../config';
import { haversine } from '../util/geo';
import type { Stop, StopKind, TrackPoint } from './types';

type Raw = Pick<Stop, 'startTs' | 'endTs' | 'lng' | 'lat'>;

const centroid = (fx: readonly TrackPoint[]): [number, number] =>
  [fx.reduce((s, p) => s + p.lng, 0) / fx.length, fx.reduce((s, p) => s + p.lat, 0) / fx.length];

/** A kind from the length alone; Part 5 turns 'unknown' into pickup, delivery or fuel. */
export function stopKind(startTs: number, endTs: number): StopKind {
  const s = (endTs - startTs) / 1000;
  return s < TRIP.stopTrafficMaxS ? 'traffic' : s >= TRIP.stopRestMinS ? 'rest' : 'unknown';
}

/**
 * Runs of fixes that stay within `stopRadiusM` of the run's first fix for at least `stopMinS`, using only fixes
 * with hAcc ≤ `stopHAccM`. Stops less than `stopMergeS` apart at the same place are merged.
 */
export function detectStops(points: readonly TrackPoint[]): Raw[] {
  const fx = points.filter((p) => p.hAccM !== null && p.hAccM <= TRIP.stopHAccM).sort((a, b) => a.ts - b.ts);
  const raw: Raw[] = [];
  for (let i = 0; i < fx.length;) {
    let j = i;
    while (j + 1 < fx.length && fx[j + 1]!.ts - fx[j]!.ts <= TRIP.stopMaxGapS * 1000
      && haversine([fx[i]!.lng, fx[i]!.lat], [fx[j + 1]!.lng, fx[j + 1]!.lat]) <= TRIP.stopRadiusM) j++;
    if (fx[j]!.ts - fx[i]!.ts >= TRIP.stopMinS * 1000) {
      const [lng, lat] = centroid(fx.slice(i, j + 1));
      raw.push({ startTs: fx[i]!.ts, endTs: fx[j]!.ts, lng, lat });
      i = j + 1;
    } else i++;
  }
  const merged: Raw[] = [];
  for (const s of raw) {
    const last = merged[merged.length - 1];
    if (last && s.startTs - last.endTs < TRIP.stopMergeS * 1000
      && haversine([last.lng, last.lat], [s.lng, s.lat]) <= TRIP.stopRadiusM) {
      const a = last.endTs - last.startTs + 1, b = s.endTs - s.startTs + 1;
      last.lng = (last.lng * a + s.lng * b) / (a + b);
      last.lat = (last.lat * a + s.lat * b) / (a + b);
      last.endTs = s.endTs;
    } else merged.push({ ...s });
  }
  return merged;
}
