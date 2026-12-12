// Display text for the Trips view (pure). Distances arrive in metres and leave in miles (imperial, like the rest of Trips).
import { MPS_PER_MPH } from '../truck/config';
import { M_PER_MI } from '../util/units';

export const fmtMiles = (m: number): string => {
  const mi = m / M_PER_MI;
  return `${mi >= 100 ? Math.round(mi).toLocaleString('en-US') : mi.toFixed(1)} mi`;
};

/** 4,980 s → "1 h 23 min"; under a minute → "<1 min". */
export function fmtDur(s: number): string {
  const m = Math.round(s / 60);
  if (m < 1) return s > 0 ? '<1 min' : '0 min';
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/** "1 h 12 min" or, when the true value is unknown between two, "1 h 12 min – 2 h 40 min". */
export const fmtRange = (low: number, high: number): string => (Math.round(high / 60) > Math.round(low / 60) ? `${fmtDur(low)} – ${fmtDur(high)}` : fmtDur(low));

export const fmtMph = (v: number | null): string => (v === null ? '—' : `${v.toFixed(1)} mph`);

/** Clock time in a zone (the device's when null): "9:05 AM". */
export const fmtClock = (ts: number, tz: string | null): string =>
  new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) }).format(ts);

/** "Dec 9, 9:05 AM". */
export const fmtDayClock = (ts: number, tz: string | null): string =>
  new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(tz ? { timeZone: tz } : {}) }).format(ts);

/** "9 AM" for a timeline tick. */
export const fmtHour = (ts: number, tz: string | null): string =>
  new Intl.DateTimeFormat('en-US', { hour: 'numeric', ...(tz ? { timeZone: tz } : {}) }).format(ts);

/** m/s → "12 mph" (one decimal under 10). */
export const fmtWind = (mps: number): string => `${(mps / MPS_PER_MPH).toFixed(mps / MPS_PER_MPH < 10 ? 1 : 0)} mph`;
export const fmtTempF = (c: number): string => `${Math.round(c * 1.8 + 32)}°F`;
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
/** 225 → "SW": the compass point a direction falls in. */
export const compass = (deg: number): string => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]!;
