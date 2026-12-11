// The speed report (PLAN Part 4.4, pure): moving average vs. the dash-style engine-on average, and the clear-road
// cruise speed in GPS mph (the owner's 71–72 is GPS, dash reads about 75).
import { TRIP } from '../config';
import { MPS_PER_MPH } from '../truck/config';
import type { Drive } from './segments';
import { per100Miles } from './harsh';
import type { DriveMode, HarshEvent, HarshKind, Stop } from './types';

export interface SpeedReport {
  distanceM: number;
  movingS: number;
  /** Standing outside stops (lights, queues), engine taken as on. */
  standstillS: number;
  /** Stop seconds by engine state. */
  stopOnS: number; stopOffS: number; stopUnknownS: number;
  movingAvgMph: number | null;
  /** distance / (moving + standing + engine-on stops): what the dash average shows. `low` counts unknown stop time as on. */
  engineOnAvgMph: { high: number; low: number } | null;
  /** Median of the cruise windows, GPS mph; the dash figure uses `dashMphPerGpsMph`. */
  cruiseGpsMph: number | null;
  cruiseDashMph: number | null;
  cruiseWindows: number;
  /** Seconds and metres in each driving mode. */
  bands: Record<DriveMode, { s: number; m: number }>;
  harsh: { total: number; per100Mi: number | null; byKind: Record<HarshKind, number> };
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mph = (m: number, s: number): number | null => (s > 0 ? m / s / MPS_PER_MPH : null);

export function speedReport(drive: Drive, stops: readonly Stop[], harsh: readonly HarshEvent[]): SpeedReport {
  const stopOnS = stops.reduce((t, s) => t + s.onS, 0);
  const stopOffS = stops.reduce((t, s) => t + s.offS, 0);
  const stopUnknownS = stops.reduce((t, s) => t + s.unknownS, 0);
  const bands: SpeedReport['bands'] = { cruise: { s: 0, m: 0 }, 'highway-slow': { s: 0, m: 0 }, city: { s: 0, m: 0 }, creep: { s: 0, m: 0 } };
  for (const w of drive.windows) { bands[w.mode].s += w.durS; bands[w.mode].m += w.distanceM; }
  const cruise = drive.windows.filter((w) => w.mode === 'cruise').map((w) => w.meanMps / MPS_PER_MPH);
  const cruiseGpsMph = cruise.length ? median(cruise) : null;
  const onHigh = drive.movingS + drive.standstillS + stopOnS;
  const high = mph(drive.distanceM, onHigh), low = mph(drive.distanceM, onHigh + stopUnknownS);
  const byKind: Record<HarshKind, number> = { brake: 0, accel: 0, corner: 0 };
  for (const e of harsh) byKind[e.kind]++;
  return {
    distanceM: drive.distanceM, movingS: drive.movingS, standstillS: drive.standstillS, stopOnS, stopOffS, stopUnknownS,
    movingAvgMph: mph(drive.distanceM, drive.movingS),
    engineOnAvgMph: high !== null && low !== null ? { high, low } : null,
    cruiseGpsMph, cruiseDashMph: cruiseGpsMph === null ? null : cruiseGpsMph * TRIP.dashMphPerGpsMph, cruiseWindows: cruise.length,
    bands,
    harsh: { total: harsh.length, per100Mi: per100Miles(harsh.length, drive.distanceM), byKind },
  };
}
