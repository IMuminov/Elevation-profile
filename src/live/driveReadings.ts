// What the Map shows while driving (src/ui/driveBar.ts): miles left, the elevation and grade under the truck, and the
// next steep grade. Pure, so the same words reach the map, the elevation chart and the tests.
import { GPS_STALE_MS } from '../config';
import { gradeClass } from '../profile/grades';
import type { AppState } from '../state/store';
import { formatDistance, formatElevation, formatSignedGrade, gradeDirection, toDisplayDistance } from '../util/units';

export interface DriveReading {
  text: string;
  /** A second, smaller line (the next grade's size). */
  sub?: string;
  /** Grade direction, for the arrow beside a grade. */
  dir?: 'up' | 'down' | 'level';
  /** 0..4 grade class (colour band). */
  level?: number;
  /** Signed grade in %, for colouring. */
  value?: number;
}

export interface DriveReadings {
  left: DriveReading;
  elev: DriveReading;
  grade: DriveReading;
  next: DriveReading;
  /** The truck has left the route: the bar says so in place of the readings that would be wrong. */
  offRoute: { text: string; finding: boolean; failed: boolean } | null;
  /** GPS is on but no position has come yet (or the last one is old). */
  waiting: boolean;
}

const DASH: DriveReading = { text: '—' };

/** The driving readings for a state at time `now`. Readings that need a fresh position on the route are "—" without one. */
export function driveReadings(s: AppState, now: number): DriveReadings {
  const u = s.units;
  const live = s.liveMode !== 'off';
  const fresh = !!s.position && now - s.position.timestamp <= GPS_STALE_MS;
  const p = s.progress;
  const la = s.lookahead;
  const valid = live && fresh && !!p && !p.offRoute && !!la && !!s.profile;
  const total = s.routes[s.activeRouteIndex]?.distance ?? s.profile?.stats.totalDistance ?? null;
  const left = live && p && s.profile ? s.profile.stats.totalDistance - p.distanceAlong : total;
  const grade = (g: number): DriveReading => ({ text: formatSignedGrade(g), dir: gradeDirection(g), level: gradeClass(g), value: g });
  let next: DriveReading = DASH;
  if (valid) {
    const seg = la.nextSteep;
    if (!seg) next = { text: 'No steep grade ahead' };
    else {
      const up = seg.avgGrade >= 0;
      const inside = la.insideSteep === seg;
      const from = Math.max(seg.startD, p.distanceAlong);
      const where = inside ? 'now' : `in ${formatDistance(Math.max(0, la.distanceToNextSteep ?? seg.startD - p.distanceAlong), u)}`;
      next = {
        text: `${up ? 'Climb' : 'Descent'} ${where}`,
        sub: `${Math.abs(seg.avgGrade).toFixed(1)}% for ${formatDistance(Math.max(0, seg.endD - from), u)}`,
        dir: up ? 'up' : 'down',
        level: gradeClass(seg.avgGrade),
        value: seg.avgGrade,
      };
    }
  }
  return {
    left: left == null ? DASH : { text: Math.round(toDisplayDistance(Math.max(0, left), u)).toString(), sub: u === 'imperial' ? 'mi left' : 'km left' },
    elev: valid ? { text: formatElevation(la.currentElevation, u) } : DASH,
    grade: valid ? grade(la.currentGrade) : DASH,
    next,
    offRoute: live && p?.offRoute
      ? { text: `Off route · ${formatDistance(p.offsetMeters, u)} away`, finding: s.rerouteStatus === 'loading', failed: s.rerouteStatus === 'failed' }
      : null,
    waiting: live && (!s.position || !fresh),
  };
}
