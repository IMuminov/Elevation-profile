// One step per pair of consecutive good fixes (pure): the base of stops, driving modes and the speed report.
import { TRIP } from '../config';
import { haversine } from '../util/geo';
import { goodFix } from './track';
import type { TrackPoint } from './types';

export interface Step {
  t0: number; t1: number;
  /** Seconds between the two fixes. */
  dt: number;
  /** Position difference (m). Parked GPS drift lives here, so use `driveM` for distance travelled. */
  distM: number;
  /** The later fix's GPS speed, else the speed implied by the positions (m/s). */
  speedMps: number;
  moving: boolean;
  /** Metres driven: the position difference while moving, 0 while standing. */
  driveM: number;
  lng: number; lat: number;
}

/**
 * Whether a step is driving: by the GPS's own speed when the fix has one. Without it, the speed implied by the positions
 * must clear the stricter `impliedMovingMps` and the step must be longer than the two fixes' accuracies added (m),
 * as two drifting fixes can each be off by their accuracy; so GPS drift
 * while parked is not counted as miles driven.
 */
export function isMoving(gpsSpeedMps: number | null, distM: number, dt: number, accM: number): boolean {
  if (gpsSpeedMps !== null) return gpsSpeedMps >= TRIP.mode.movingMps;
  return distM / dt >= TRIP.mode.impliedMovingMps && distM > accM;
}

/** Steps over the day's good fixes. A time gap (over `trackGapMs`) or a GPS jump leaves no step. */
export function buildSteps(points: readonly TrackPoint[]): Step[] {
  const out: Step[] = [];
  let prev: TrackPoint | null = null;
  for (const p of points) {
    if (!goodFix(p)) continue;
    if (prev && p.ts > prev.ts && p.ts - prev.ts <= TRIP.trackGapMs) {
      const dt = (p.ts - prev.ts) / 1000;
      const distM = haversine([prev.lng, prev.lat], [p.lng, p.lat]);
      if (distM / dt <= TRIP.maxStepMps) {
        const speedMps = p.speedMps ?? distM / dt;
        const moving = isMoving(p.speedMps, distM, dt, (prev.hAccM ?? 0) + (p.hAccM ?? 0));
        out.push({ t0: prev.ts, t1: p.ts, dt, distM, speedMps, moving, driveM: moving ? distM : 0, lng: p.lng, lat: p.lat });
      }
    }
    prev = p;
  }
  return out;
}
