import { TRUCK_MODEL, validateProfile, type TruckProfile } from './profile';
import { enginePowerForFuelW } from './fuelModel';
import { G, galPerHToFuelWatts, mphToMps } from './units';

/** Documented assumption (spec §4): 35 % of flat road load is rolling resistance, 65 % aerodynamic. */
export const DEFAULT_ROLLING_SHARE = 0.35;

export interface MeasuredFlatInput {
  speedMph: number;
  mpg: number;
  massKg: number;
  /** Fraction of road load that is rolling resistance (0..1). */
  rollingShare?: number;
}

export type CalibrationResult =
  | { ok: true; profile: TruckProfile; roadLoadN: number; wheelPowerW: number; galPerH: number }
  | { ok: false; reason: string };

/**
 * Measured flat-road mode: a genuine steady-state (speed, MPG, mass) fixes the road load on a level road.
 *   fuel W → brake power (via the profile's efficiency model) → minus aux → × drivetrain η → wheel power → force.
 * The force is split rolling/aero by `rollingShare`; Crr and CdA follow. Gravity is untouched (g, mass, θ).
 * Historical-trip mode never calls this: it fits nothing.
 */
export function calibrateMeasuredFlat(base: TruckProfile, input: MeasuredFlatInput): CalibrationResult {
  const share = input.rollingShare ?? DEFAULT_ROLLING_SHARE;
  const { speedMph, mpg, massKg } = input;
  if (![speedMph, mpg, massKg, share].every(Number.isFinite)) return { ok: false, reason: 'non-finite input' };
  if (speedMph <= 0 || mpg <= 0 || massKg <= 0) return { ok: false, reason: 'speed, MPG and mass must be positive' };
  if (share <= 0 || share >= 1) return { ok: false, reason: 'rolling share must be between 0 and 1' };
  const baseErrs = validateProfile({ ...base, massKg });
  if (baseErrs.length) return { ok: false, reason: baseErrs[0] ?? 'invalid base profile' };

  const v = mphToMps(speedMph);
  const galPerH = speedMph / mpg;
  const fuelW = galPerHToFuelWatts(galPerH, base.dieselJPerGal);
  const engineW = enginePowerForFuelW(base, fuelW);
  const wheelW = (engineW - base.auxPowerW) * base.drivetrainEfficiency;
  if (!(wheelW > 0)) return { ok: false, reason: 'fuel rate does not cover idle and auxiliary load' };

  const roadLoadN = wheelW / v;
  const crr = (share * roadLoadN) / (massKg * G);
  const cdA = ((1 - share) * roadLoadN) / (0.5 * base.airDensity * v * v);
  const r = TRUCK_MODEL.ranges;
  if (crr < r.crr[0] || crr > r.crr[1]) return { ok: false, reason: `implied Crr ${crr.toFixed(5)} is physically implausible` };
  if (cdA < r.cdA[0] || cdA > r.cdA[1]) return { ok: false, reason: `implied CdA ${cdA.toFixed(2)} m² is physically implausible` };

  const profile: TruckProfile = {
    ...base,
    massKg,
    crr,
    cdA,
    calibration: { mode: 'measuredFlat', speedMph, mpg, massKg, rollingShare: share, isFlatReference: true },
  };
  return { ok: true, profile, roadLoadN, wheelPowerW: wheelW, galPerH };
}

/** True only for a genuine measured steady-state reference (never for the historical 8 MPG trip). */
export const isFlatReference = (p: TruckProfile): boolean => p.calibration.isFlatReference;
