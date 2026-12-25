// Whether the sun is up at a place and instant (the standard low-precision solar position formula). Pure.
import type { LngLat } from '../types';

const RAD = Math.PI / 180;

/** The sun's height above the horizon (degrees). */
export function sunElevation(ts: number, [lng, lat]: LngLat): number {
  const d = ts / 86_400_000 + 2440587.5 - 2451545; // days since 2000-01-01 12:00 UTC
  const g = (357.529 + 0.98560028 * d) * RAD;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const sidereal = (280.46061837 + 360.98564736629 * d + lng) * RAD;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(sidereal - ra)) / RAD;
}

/** Sunrise to sunset (the sun's upper edge at the horizon). */
export const isDay = (ts: number, at: LngLat): boolean => sunElevation(ts, at) > -0.833;
