// Stats of one or several analysed days added up (pure): what the Trips view's stat tiles show.
import { TRIP } from '../config';
import { MPS_PER_MPH } from '../truck/config';
import { per100Miles } from './harsh';
import type { DayAnalysis } from './analyze';
import type { DriveMode, HarshKind } from './types';

export interface TripStats {
  distanceM: number;
  movingS: number;
  /** Engine-on time not moving: standing outside stops + stops whose engine is on. `high` also counts unknown stop time. */
  idle: { lowS: number; highS: number };
  /** Stop time with the engine off, and with no usable evidence either way. */
  offS: number;
  unknownS: number;
  movingAvgMph: number | null;
  engineOnAvgMph: { high: number; low: number } | null;
  cruiseGpsMph: number | null;
  cruiseDashMph: number | null;
  cruiseWindows: number;
  bands: Record<DriveMode, { s: number; m: number }>;
  harsh: { total: number; per100Mi: number | null; byKind: Record<HarshKind, number> };
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mph = (m: number, s: number): number | null => (s > 0 ? m / s / MPS_PER_MPH : null);

export function combineStats(days: readonly DayAnalysis[]): TripStats {
  let distanceM = 0, movingS = 0, standstillS = 0, stopOnS = 0, offS = 0, unknownS = 0;
  const bands: TripStats['bands'] = { cruise: { s: 0, m: 0 }, 'highway-slow': { s: 0, m: 0 }, city: { s: 0, m: 0 }, creep: { s: 0, m: 0 } };
  const byKind: Record<HarshKind, number> = { brake: 0, accel: 0, corner: 0 };
  const cruise: number[] = [];
  for (const d of days) {
    const r = d.report;
    distanceM += r.distanceM; movingS += r.movingS; standstillS += r.standstillS;
    stopOnS += r.stopOnS; offS += r.stopOffS; unknownS += r.stopUnknownS;
    for (const k of Object.keys(bands) as DriveMode[]) { bands[k].s += r.bands[k].s; bands[k].m += r.bands[k].m; }
    for (const k of Object.keys(byKind) as HarshKind[]) byKind[k] += r.harsh.byKind[k];
    for (const w of d.windows) if (w.mode === 'cruise') cruise.push(w.meanMps / MPS_PER_MPH);
  }
  const onS = movingS + standstillS + stopOnS;
  const high = mph(distanceM, onS), low = mph(distanceM, onS + unknownS);
  const cruiseGpsMph = cruise.length ? median(cruise) : null;
  const total = byKind.brake + byKind.accel + byKind.corner;
  return {
    distanceM, movingS,
    idle: { lowS: standstillS + stopOnS, highS: standstillS + stopOnS + unknownS },
    offS, unknownS,
    movingAvgMph: mph(distanceM, movingS),
    engineOnAvgMph: high !== null && low !== null ? { high, low } : null,
    cruiseGpsMph, cruiseDashMph: cruiseGpsMph === null ? null : cruiseGpsMph * TRIP.dashMphPerGpsMph, cruiseWindows: cruise.length,
    bands, harsh: { total, per100Mi: per100Miles(total, distanceM), byKind },
  };
}
