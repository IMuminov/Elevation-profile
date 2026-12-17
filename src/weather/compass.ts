// The live compass's math. Pure: the DOM listener (weather/compassLive.ts) hands in the orientation event's numbers.
// Headings are degrees clockwise from true/magnetic north, 0..360.
import { WEATHER } from '../config';

const norm = (d: number): number => ((d % 360) + 360) % 360;
const RAD = Math.PI / 180;

export interface OrientationReading {
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  /** True for `deviceorientationabsolute` (Android): alpha is measured from north. */
  absolute: boolean;
  /** iPhone/iPad: the heading Safari works out itself, and its accuracy (± degrees, −1 = not calibrated). */
  webkitCompassHeading?: number | null;
  webkitCompassAccuracy?: number | null;
}

export interface Heading {
  deg: number;
  /** ± degrees when the device says; null when it does not. */
  accuracyDeg: number | null;
}

/**
 * Which way the top of the screen points. iOS gives it directly. Elsewhere it is worked out from alpha, beta and gamma
 * (W3C Device Orientation, "compass heading" example), so it stays right with the phone held upright, not only flat.
 * `screenDeg` is the screen's rotation (0 portrait, 90 landscape turned left...). Null when there is no usable heading.
 */
export function headingOf(r: OrientationReading, screenDeg: number): Heading | null {
  if (typeof r.webkitCompassHeading === 'number' && Number.isFinite(r.webkitCompassHeading)) {
    const acc = r.webkitCompassAccuracy;
    return { deg: norm(r.webkitCompassHeading + screenDeg), accuracyDeg: typeof acc === 'number' && Number.isFinite(acc) ? acc : null };
  }
  if (!r.absolute || r.alpha === null || !Number.isFinite(r.alpha)) return null;
  const a = r.alpha * RAD, b = (r.beta ?? 0) * RAD, g = (r.gamma ?? 0) * RAD;
  const cA = Math.cos(a), sA = Math.sin(a), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const vx = -cA * sG - sA * sB * cG;
  const vy = -sA * sG + cA * sB * cG;
  // lying nearly flat, the formula (the way the camera looks) turns with the slightest tilt: alpha alone is the heading
  const deg = Math.hypot(vx, vy) < WEATHER.compass.flatSine ? 360 - r.alpha : Math.atan2(vx, vy) / RAD;
  return { deg: norm(deg + screenDeg), accuracyDeg: null };
}

/** Moves `prev` toward `next` by `k` (0..1) the short way round (359° → 1° goes through 0°). */
export function smoothAngle(prev: number | null, next: number, k: number): number {
  if (prev === null) return norm(next);
  const diff = ((next - prev + 540) % 360) - 180;
  return norm(prev + diff * k);
}

/** Where the wind comes from, measured from the top of the phone (0 = straight ahead, 90 = from the right). */
export const windRelative = (windFromDeg: number, headingDeg: number): number => norm(windFromDeg - headingDeg);

/** The wind against the way the phone points, in plain words. */
export function windSideText(windFromDeg: number, headingDeg: number): string {
  const r = windRelative(windFromDeg, headingDeg);
  if (r < 22.5 || r >= 337.5) return 'Wind straight ahead';
  if (r < 67.5) return 'Wind from ahead, right';
  if (r < 112.5) return 'Wind from the right';
  if (r < 157.5) return 'Wind from behind, right';
  if (r < 202.5) return 'Wind straight from behind';
  if (r < 247.5) return 'Wind from behind, left';
  if (r < 292.5) return 'Wind from the left';
  return 'Wind from ahead, left';
}

/** The compass needs calibrating: iOS says so (−1) or its error is over `badDeg`. */
export const needsCalibration = (h: Heading, badDeg: number): boolean => h.accuracyDeg !== null && (h.accuracyDeg < 0 || h.accuracyDeg > badDeg);
