// Wind vector maths and air density (pure; PLAN Part 7.1–7.2). Wind is averaged as vectors, never as angles.
import { WEATHER } from '../config';

const RAD = Math.PI / 180;

/** Speed and the direction the wind comes FROM → components of where the air goes (u east, v north). */
export const toUv = (speedMps: number, fromDeg: number): { u: number; v: number } =>
  ({ u: -speedMps * Math.sin(fromDeg * RAD), v: -speedMps * Math.cos(fromDeg * RAD) });

export function fromUv(u: number, v: number): { speedMps: number; dirDeg: number } {
  const speedMps = Math.hypot(u, v);
  if (speedMps < 1e-9) return { speedMps: 0, dirDeg: 0 };
  return { speedMps, dirDeg: (Math.atan2(-u, -v) / RAD + 360) % 360 };
}

/** Weighted mean of wind vectors (weights need not add up to 1). */
export function blendUv(items: ReadonlyArray<{ u: number; v: number; w: number }>): { u: number; v: number } {
  let su = 0, sv = 0, sw = 0;
  for (const i of items) { su += i.u * i.w; sv += i.v * i.w; sw += i.w; }
  return sw > 0 ? { u: su / sw, v: sv / sw } : { u: 0, v: 0 };
}

/** Wind at the truck's height from the 10 m value (log profile). */
export const heightFactor = (
  z0 = WEATHER.roughnessM, z = WEATHER.truckHeightM, zRef = WEATHER.windRefHeightM,
): number => Math.log(z / z0) / Math.log(zRef / z0);

/**
 * Wind against the truck's travel. `headMps` > 0 means a headwind; `crossMps` > 0 means the wind comes from the
 * truck's right. `fromDeg` is where the wind comes from, `headingDeg` the truck's GPS bearing.
 */
export function headCross(speedMps: number, fromDeg: number, headingDeg: number): { headMps: number; crossMps: number } {
  const d = (fromDeg - headingDeg) * RAD;
  return { headMps: speedMps * Math.cos(d), crossMps: speedMps * Math.sin(d) };
}

/** Air density (kg/m³) from station pressure (hPa) and temperature (°C): ρ = p / (R·T). */
export const airDensity = (pressureHpa: number, tempC: number): number =>
  (pressureHpa * 100) / (WEATHER.gasConstant * (tempC + 273.15));

/** Station pressure of the standard atmosphere at a height (hPa), for places with no pressure reading. */
export const standardPressureHpa = (elevationM: number): number => 1013.25 * Math.pow(1 - 2.25577e-5 * elevationM, 5.25588);

/** Linear interpolation of a possibly missing value. */
export const lerpNullable = (a: number | null, b: number | null, t: number): number | null =>
  a === null ? b : b === null ? a : a + (b - a) * t;
