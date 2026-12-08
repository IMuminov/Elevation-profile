import { elevationAt, gradeAt } from '../chart/chartMath';
import type { Profile, Segment } from '../types';
import { indexAtDistance } from '../util/polyline';
import { windowStats } from '../profile/stats';

export interface Lookahead {
  currentElevation: number;
  currentGrade: number;
  windowEnd: number;
  netChange: number;
  totalClimb: number;
  totalDescent: number;
  highest: { e: number; d: number };
  lowest: { e: number; d: number };
  steepest: { grade: number; d: number };
  nextSteep: Segment | null;
  distanceToNextSteep: number | null;
  nextClimb: Segment | null;
  nextDescent: Segment | null;
  /** Steep section we are currently on (remaining length = insideSteep.endD - distanceAlong). */
  insideSteep: Segment | null;
}

export function computeLookahead(profile: Profile, distanceAlong: number, windowMeters: number): Lookahead {
  const pts = profile.points;
  const total = profile.stats.totalDistance;
  const d = Math.max(0, Math.min(total, distanceAlong));
  const windowEnd = Math.min(total, d + windowMeters);
  const ds = pts.map((p) => p.d);
  const idx = indexAtDistance(ds, d);
  const w = windowStats(pts, d, windowEnd)!;
  const insideSteep = profile.steepSections.find((s) => s.startD <= d && d <= s.endD) ?? null;
  const upcoming = profile.steepSections.find((s) => s.startD > d) ?? null;
  const nextSteep = insideSteep ?? upcoming;
  const cur = elevationAt(pts, d);
  return {
    currentElevation: cur,
    // interpolated like the 3-second prediction, so both readings share one convention
    currentGrade: Number.isFinite(gradeAt(pts, d)) ? gradeAt(pts, d) : pts[idx]!.grade,
    windowEnd,
    netChange: elevationAt(pts, windowEnd) - cur,
    totalClimb: w.ascent,
    totalDescent: w.descent,
    highest: { e: w.highest.e, d: w.highest.d },
    lowest: { e: w.lowest.e, d: w.lowest.d },
    steepest: w.steepest,
    nextSteep,
    distanceToNextSteep: nextSteep ? (insideSteep ? 0 : nextSteep.startD - d) : null,
    nextClimb: profile.climbs.find((s) => s.endD > d) ?? null,
    nextDescent: profile.descents.find((s) => s.endD > d) ?? null,
    insideSteep,
  };
}
