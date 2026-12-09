/** Central unit conversions for the truck feature. SI internally; convert only at the edges. */
import { M_PER_MI } from '../../util/units';
import { G, MPS_PER_MPH } from '../config';

export { G, MPS_PER_MPH };
export const KG_PER_LB = 0.45359237;
export const W_PER_HP = 745.7;
export const M_PER_MILE = M_PER_MI;
/** Newton-metres per pound-foot. */
export const NM_PER_LBFT = 1.3558179483314004;

export const mphToMps = (mph: number): number => mph * MPS_PER_MPH;
export const mpsToMph = (mps: number): number => mps / MPS_PER_MPH;
export const lbToKg = (lb: number): number => lb * KG_PER_LB;
export const kgToLb = (kg: number): number => kg / KG_PER_LB;
export const wattsToHp = (w: number): number => w / W_PER_HP;
export const hpToWatts = (hp: number): number => hp * W_PER_HP;
export const lbftToNm = (v: number): number => v * NM_PER_LBFT;
export const nmToLbft = (v: number): number => v / NM_PER_LBFT;
export const metersToMiles = (m: number): number => m / M_PER_MILE;
export const milesToMeters = (mi: number): number => mi * M_PER_MILE;
export const gradePctToFraction = (pct: number): number => pct / 100;
export const gradeFractionToPct = (f: number): number => f * 100;

/** Gallons/hour from engine fuel energy rate (W) and diesel energy per US gallon (J). */
export const fuelWattsToGalPerH = (fuelW: number, jPerGal: number): number => (fuelW * 3600) / jPerGal;
export const galPerHToFuelWatts = (gph: number, jPerGal: number): number => (gph * jPerGal) / 3600;

/** MPG, or null when the fuel rate is not positive or inputs are not finite (never NaN/Infinity). */
export function mpgFrom(speedMph: number, galPerH: number): number | null {
  if (!Number.isFinite(speedMph) || !Number.isFinite(galPerH)) return null;
  if (speedMph <= 0 || galPerH <= 0) return null;
  return speedMph / galPerH;
}
