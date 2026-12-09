import { G } from './units';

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

/** Returns null for non-finite, non-positive-mass or negative-speed input. */
export function roadForces(i: RoadLoadInput): RoadForces | null {
  const a = i.accelMps2 ?? 0;
  const meff = i.effectiveMassKg ?? i.massKg;
  const vals = [i.massKg, i.speedMps, i.gradeFraction, i.crr, i.cdA, i.airDensity, a, meff];
  if (!vals.every(Number.isFinite) || i.massKg <= 0 || i.speedMps < 0 || meff <= 0) return null;
  const th = gradeAngle(i.gradeFraction);
  const roll = i.crr * i.massKg * G * Math.cos(th);
  const aero = 0.5 * i.airDensity * i.cdA * i.speedMps * i.speedMps;
  const grade = i.massKg * G * Math.sin(th);
  const accel = meff * a;
  const total = roll + aero + grade + accel;
  return { roll, aero, grade, accel, total, wheelPowerW: total * i.speedMps };
}

/** Effective mass including rotating inertia. */
export const effectiveMass = (massKg: number, rotatingFraction: number): number =>
  massKg * (1 + rotatingFraction);
