import type { LngLat } from '../../types';
import { haversine } from '../../util/geo';

/** Grade fraction = rise / horizontal run. Returns NaN for invalid input or a non-positive run. */
export function gradeFraction(riseM: number, horizontalM: number): number {
  if (!Number.isFinite(riseM) || !Number.isFinite(horizontalM) || horizontalM <= 0) return NaN;
  return riseM / horizontalM;
}
export const gradePercent = (fraction: number): number => fraction * 100;
export const fractionFromPercent = (pct: number): number => pct / 100;
/** Slope angle in radians = atan(fraction). */
export const gradeAngle = (fraction: number): number => Math.atan(fraction);
/** Inclined (along-slope) length for a horizontal run at the given grade fraction. */
export const inclinedDistance = (horizontalM: number, fraction: number): number =>
  horizontalM * Math.sqrt(1 + fraction * fraction);

/** Cumulative horizontal (great-circle) distance along [lng,lat] geometry; repeated points add 0. */
export function horizontalDistances(coords: readonly LngLat[]): Float64Array {
  const out = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) out[i] = out[i - 1]! + haversine(coords[i - 1]!, coords[i]!);
  return out;
}
