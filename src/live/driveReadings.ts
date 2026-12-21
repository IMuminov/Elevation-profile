// What the drive bar shows while driving (src/ui/driveBar.ts): the grade under the truck, the off-route notice and
// whether GPS is still coming. Pure, so the same words reach the bar and the tests. (The weather beside it is
// src/live/driveWeather.ts.)
import { GPS_STALE_MS } from '../config';
import { gradeClass } from '../profile/grades';
import type { AppState } from '../state/store';
import { formatDistance, formatSignedGrade, gradeDirection } from '../util/units';

export interface DriveReading {
  text: string;
  /** Grade direction, for the arrow beside a grade. */
  dir?: 'up' | 'down' | 'level';
  /** 0..4 grade class (colour band). */
  level?: number;
  /** Signed grade in %, for colouring. */
  value?: number;
}

export interface DriveReadings {
  grade: DriveReading;
  /** The truck has left the route: the bar says so in place of the readings that would be wrong. */
  offRoute: { text: string; finding: boolean; failed: boolean } | null;
  /** GPS is on but no position has come yet (or the last one is old). */
  waiting: boolean;
}

const DASH: DriveReading = { text: '—' };

/** The driving readings for a state at time `now`. The grade needs a fresh position on the route: "—" without one. */
export function driveReadings(s: AppState, now: number): DriveReadings {
  const live = s.liveMode !== 'off';
  const fresh = !!s.position && now - s.position.timestamp <= GPS_STALE_MS;
  const p = s.progress;
  const la = s.lookahead;
  const valid = live && fresh && !!p && !p.offRoute && !!la && !!s.profile;
  const g = valid ? la.currentGrade : null;
  return {
    grade: g === null ? DASH : { text: formatSignedGrade(g), dir: gradeDirection(g), level: gradeClass(g), value: g },
    offRoute: live && p?.offRoute
      ? { text: `Off route · ${formatDistance(p.offsetMeters, s.units)} away`, finding: s.rerouteStatus === 'loading', failed: s.rerouteStatus === 'failed' }
      : null,
    waiting: live && (!s.position || !fresh),
  };
}
