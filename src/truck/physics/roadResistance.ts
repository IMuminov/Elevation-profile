import { G } from './units';

/** Yaw beyond this adds no more drag in the model (rad, about 15°): the quadratic law is only good for modest yaw. */
const MAX_YAW_RAD = (15 * Math.PI) / 180;

export interface RoadLoadInput {
  massKg: number;
  speedMps: number;
  /** rise/run as a fraction (0.01 = 1 %). Angle θ = atan(grade). */
  gradeFraction: number;
  crr: number;
  cdA: number;
  airDensity: number;
  /** m/s²; default 0. */
  accelMps2?: number;
  /** Effective mass for acceleration (kg); defaults to massKg. */
  effectiveMassKg?: number;
  /** Wind along the heading at the truck's height (m/s); positive = against the truck. Default 0 (still air). */
  headwindMps?: number;
  /** Wind across the heading (m/s, sign does not matter). Default 0. */
  crosswindMps?: number;
  /** CdA(yaw) = CdA₀ (1 + k·yaw²), yaw in radians. Default 0: yaw does not change drag. */
  yawDragK?: number;
  /** Multiplies the rolling coefficient (wet road). Default 1. */
  crrFactor?: number;
}

export interface RoadForces {
  roll: number;
  aero: number;
  grade: number;
  accel: number;
  total: number;
  /** F_total × v (W); negative = braking/coasting required. */
  wheelPowerW: number;
}

export const gradeAngle = (gradeFraction: number): number => Math.atan(gradeFraction);

/**
 * Aerodynamic drag force (N, signed along the motion): ½ ρ CdA(yaw) · vr·|vr| with vr = v + headwind, the air speed along
 * the heading. A tailwind faster than the truck gives a negative force (the wind pushes). Yaw = atan(cross / |vr|),
 * limited to `maxYawRad`. With no wind it is the plain ½ ρ CdA v².
 */
export function aeroForce(
  speedMps: number, cdA: number, airDensity: number,
  wind: { headMps?: number; crossMps?: number; yawK?: number; maxYawRad?: number } = {},
): number {
  const vr = speedMps + (wind.headMps ?? 0);
  const cross = wind.crossMps ?? 0;
  let cd = cdA;
  if (cross !== 0 && wind.yawK) {
    const yaw = Math.min(wind.maxYawRad ?? MAX_YAW_RAD, Math.atan2(Math.abs(cross), Math.abs(vr)));
    cd = cdA * (1 + wind.yawK * yaw * yaw);
  }
  return 0.5 * airDensity * cd * vr * Math.abs(vr);
}

/** Returns null for non-finite, non-positive-mass or negative-speed input. */
export function roadForces(i: RoadLoadInput): RoadForces | null {
  const a = i.accelMps2 ?? 0;
  const meff = i.effectiveMassKg ?? i.massKg;
  const head = i.headwindMps ?? 0, cross = i.crosswindMps ?? 0, crrF = i.crrFactor ?? 1;
  const vals = [i.massKg, i.speedMps, i.gradeFraction, i.crr, i.cdA, i.airDensity, a, meff, head, cross, crrF];
  if (!vals.every(Number.isFinite) || i.massKg <= 0 || i.speedMps < 0 || meff <= 0) return null;
  const th = gradeAngle(i.gradeFraction);
  const roll = i.crr * crrF * i.massKg * G * Math.cos(th);
  const aero = aeroForce(i.speedMps, i.cdA, i.airDensity, { headMps: head, crossMps: cross, yawK: i.yawDragK });
  const grade = i.massKg * G * Math.sin(th);
  const accel = meff * a;
  const total = roll + aero + grade + accel;
  return { roll, aero, grade, accel, total, wheelPowerW: total * i.speedMps };
}

/** Effective mass including rotating inertia. */
export const effectiveMass = (massKg: number, rotatingFraction: number): number =>
  massKg * (1 + rotatingFraction);
