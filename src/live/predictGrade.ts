import { gradeAt } from '../chart/chartMath';
import { GPS_STALE_MS, MIN_MOVING_MPS, PREDICT_HORIZON_S } from '../config';
import type { Profile, RouteProgress } from '../types';

export interface PredictGradeInput {
  profile: Profile | null;
  progress: RouteProgress | null;
  /** Smoothed vehicle speed from the live controller, m/s. */
  speedMps: number | null;
  /** Timestamp (ms) of the GPS fix the progress came from. */
  fixTimestamp: number | null;
  now: number;
  horizonS?: number;
}

/** Why there is no prediction (shown as "—"). */
export type NoPrediction = 'stationary' | 'off-route' | 'stale' | 'no-data' | 'route-end';

export interface GradePrediction {
  /** Signed, smoothed road grade (%) at the projected position; same convention as the current grade. */
  grade: number | null;
  reason: NoPrediction | null;
  /** Projected distance along the route (m). */
  targetDistance: number | null;
}

/**
 * "Grade in 3 sec": the profile's smoothed grade where the truck will be after `horizonS` seconds at its
 * current speed. It reads the existing smoothed grade series instead of differencing two elevations over
 * ~80 m, which would bring back the noise spikes the 500 m median-slope smoothing removes.
 */
export function predictGrade(input: PredictGradeInput): GradePrediction {
  const none = (reason: NoPrediction): GradePrediction => ({ grade: null, reason, targetDistance: null });
  const { profile, progress, speedMps, fixTimestamp, now } = input;
  if (!profile || profile.points.length < 2) return none('no-data');
  if (fixTimestamp == null || now - fixTimestamp > GPS_STALE_MS) return none('stale');
  if (!progress || progress.offRoute) return none('off-route');
  if (speedMps == null || !Number.isFinite(speedMps) || speedMps < MIN_MOVING_MPS) return none('stationary');
  const target = progress.distanceAlong + speedMps * (input.horizonS ?? PREDICT_HORIZON_S);
  if (target > profile.stats.totalDistance) return none('route-end');
  const g = gradeAt(profile.points, target);
  if (!Number.isFinite(g)) return none('no-data');
  return { grade: g, reason: null, targetDistance: target };
}
