import { DRIVETRAIN } from '../config';
import { lbftToNm, wattsToHp } from './units';

export type TorquePoint = readonly [rpm: number, lbFt: number];

/** hp = lb-ft × rpm / 5252 (spec §7). */
export const hpFromTorque = (lbFt: number, rpm: number): number => (lbFt * rpm) / 5252;
export const rpmToRadPerS = (rpm: number): number => (rpm * 2 * Math.PI) / 60;

/** Engine torque (N·m) from an APPROXIMATE curve; clamped (never extrapolated) below the first point, 0 when governed. */
export function torqueNm(rpm: number, curve: readonly TorquePoint[] = DRIVETRAIN.torqueCurveLbFt): number {
  if (!Number.isFinite(rpm) || rpm <= 0 || curve.length === 0) return 0;
  const first = curve[0] as TorquePoint;
  const last = curve[curve.length - 1] as TorquePoint;
  if (rpm > DRIVETRAIN.governedRpm) return 0;
  if (rpm <= first[0]) return lbftToNm(first[1]);
  if (rpm >= last[0]) return lbftToNm(last[1]);
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1] as TorquePoint;
    const b = curve[i] as TorquePoint;
    if (rpm <= b[0]) return lbftToNm(a[1] + ((b[1] - a[1]) * (rpm - a[0])) / (b[0] - a[0]));
  }
  return 0;
}

/** P_available = min(rated, torque(rpm) × ω) at the crankshaft (W). */
export function availablePowerW(rpm: number, ratedPowerW: number, curve?: readonly TorquePoint[]): number {
  if (!Number.isFinite(rpm) || !Number.isFinite(ratedPowerW) || ratedPowerW <= 0) return 0;
  return Math.max(0, Math.min(ratedPowerW, torqueNm(rpm, curve) * rpmToRadPerS(rpm)));
}

/** The base torque curve scaled to another engine's peak (undefined: the base curve). */
export const scaledCurve = (scale: number | undefined): readonly TorquePoint[] | undefined =>
  scale === undefined || scale === 1 ? undefined : DRIVETRAIN.torqueCurveLbFt.map(([rpm, t]) => [rpm, t * scale] as const);

export const availableHp = (rpm: number, ratedPowerW: number): number => wattsToHp(availablePowerW(rpm, ratedPowerW));

/** Is rpm inside [minRpm, maxRpm]? */
export const rpmInWindow = (rpm: number): boolean => rpm >= DRIVETRAIN.minRpm && rpm <= DRIVETRAIN.maxRpm;

