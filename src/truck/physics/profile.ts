import { TRUCK } from '../config';
import type { TruckId } from '../trucks';
import { hpToWatts, galPerHToFuelWatts } from './units';

/** Where the road-load parameters came from. The historical trip is evidence only and never a flat reference. */
export type Calibration =
  | { mode: 'historicalTrip'; mpg: number; miles: number | null; massKg: number | null; isFlatReference: false }
  | { mode: 'measuredFlat'; speedMph: number; mpg: number; massKg: number; rollingShare: number; isFlatReference: true }
  | { mode: 'manual'; isFlatReference: false };

/** Fuel-efficiency model. `willans` = fuel power F0 + P/slope (explicit idle/low-load term); `constant` = fallback. */
export type EfficiencySpec =
  | { kind: 'constant'; eta: number }
  | {
      kind: 'willans';
      /** Overall efficiency (brake power / fuel power) at refPowerW; sets the slope. */
      etaRef: number;
      refPowerW: number;
      /** RPM penalty on the variable fuel term: 1 + rpmPenalty*((rpm-rpmBest)/rpmBest)^2. */
      rpmBest: number;
      rpmPenalty: number;
    };

export interface TruckProfile {
  massKg: number;
  crr: number;
  cdA: number;
  airDensity: number;
  drivetrainEfficiency: number;
  auxPowerW: number;
  /** Rotating-inertia allowance: m_eff = m × (1 + this). */
  rotatingMassFraction: number;
  dieselJPerGal: number;
  idleFuelGalPerH: number;
  ratedPowerW: number;
  /** Which truck this is: only its own fill-up intervals calibrate it. Absent: any. */
  truck?: TruckId;
  /** Peak torque as a multiple of the base curve's (absent: 1). */
  torqueScale?: number;
  efficiency: EfficiencySpec;
  calibration: Calibration;
}

/** Physics-layer constants (priors, logged in docs/DECISIONS.md). */
export const TRUCK_MODEL = {
  /** Typical effective-mass allowance for drivetrain rotating inertia in high gear (prior). */
  rotatingMassFraction: 0.03,
  /** Engine power where the representative 0.42 efficiency applies (~70 mph, 55,000 lb, level road). */
  refPowerW: 140_000,
  rpmBest: 1300,
  rpmPenalty: 0.15,
  /** Model audit M8 (prior): above this share of rated power the engine's variable fuel rises, by up to this share at
   *  full power (quadratic), so efficiency peaks below full load instead of at it (0.44 → about 0.415 at rated). */
  fullLoadFrom: 0.8,
  fullLoadPenalty: 0.06,
  /** Below this fraction of rated power the state is reported as low load. */
  lowLoadFraction: 0.1,
  /** Retarder/engine-brake capacity (W) before service brakes are required (prior). */
  coastBrakeCapacityW: 200_000,
  /** Plausible physical ranges used by validation and flat calibration. */
  ranges: {
    massKg: [5_000, 60_000],
    crr: [0.002, 0.015],
    cdA: [2, 10],
    airDensity: [0.8, 1.4],
    drivetrainEfficiency: [0.8, 1],
    auxPowerW: [0, 30_000],
    rotatingMassFraction: [0, 0.2],
    etaRef: [0.2, 0.55],
  },
} as const;

export function defaultProfile(): TruckProfile {
  const p = TRUCK.priors;
  return {
    massKg: TRUCK.vehicle.referenceMassKg,
    crr: p.crr,
    cdA: p.cdA,
    airDensity: p.airDensity,
    drivetrainEfficiency: p.drivetrainEfficiency,
    auxPowerW: p.auxLoadW,
    rotatingMassFraction: TRUCK_MODEL.rotatingMassFraction,
    dieselJPerGal: p.dieselLhvMJPerGal * 1e6,
    idleFuelGalPerH: p.idleFuelGalPerH,
    ratedPowerW: hpToWatts(TRUCK.vehicle.ratedPowerHp),
    efficiency: {
      kind: 'willans',
      etaRef: p.engineThermalEfficiency,
      refPowerW: TRUCK_MODEL.refPowerW,
      rpmBest: TRUCK_MODEL.rpmBest,
      rpmPenalty: TRUCK_MODEL.rpmPenalty,
    },
    calibration: {
      mode: 'historicalTrip',
      mpg: TRUCK.observedTrip.mpg,
      miles: TRUCK.observedTrip.miles,
      massKg: null,
      isFlatReference: false,
    },
  };
}

type Range = readonly [number, number];

/** Returns human-readable problems; empty array = valid. */
export function validateProfile(p: TruckProfile): string[] {
  const r = TRUCK_MODEL.ranges;
  const errs: string[] = [];
  const chk = (name: string, v: number, range: Range): void => {
    if (!Number.isFinite(v)) errs.push(`${name} must be a finite number`);
    else if (v < range[0] || v > range[1]) errs.push(`${name} ${v} outside ${range[0]}..${range[1]}`);
  };
  chk('massKg', p.massKg, r.massKg);
  chk('crr', p.crr, r.crr);
  chk('cdA', p.cdA, r.cdA);
  chk('airDensity', p.airDensity, r.airDensity);
  chk('drivetrainEfficiency', p.drivetrainEfficiency, r.drivetrainEfficiency);
  chk('auxPowerW', p.auxPowerW, r.auxPowerW);
  chk('rotatingMassFraction', p.rotatingMassFraction, r.rotatingMassFraction);
  if (!Number.isFinite(p.dieselJPerGal) || p.dieselJPerGal <= 0) errs.push('dieselJPerGal must be > 0');
  if (!Number.isFinite(p.idleFuelGalPerH) || p.idleFuelGalPerH < 0) errs.push('idleFuelGalPerH must be >= 0');
  if (!Number.isFinite(p.ratedPowerW) || p.ratedPowerW <= 0) errs.push('ratedPowerW must be > 0');
  const e = p.efficiency;
  if (e.kind === 'constant') chk('eta', e.eta, [0.05, 0.6]);
  else {
    chk('etaRef', e.etaRef, r.etaRef);
    if (!Number.isFinite(e.refPowerW) || e.refPowerW <= 0) errs.push('refPowerW must be > 0');
    else if (Number.isFinite(p.dieselJPerGal) && p.dieselJPerGal > 0 && e.etaRef > 0) {
      const f0 = galPerHToFuelWatts(p.idleFuelGalPerH, p.dieselJPerGal);
      if (e.refPowerW / e.etaRef <= f0) errs.push('idle fuel rate exceeds fuel power implied by etaRef');
    }
    if (!Number.isFinite(e.rpmBest) || e.rpmBest <= 0) errs.push('rpmBest must be > 0');
    if (!Number.isFinite(e.rpmPenalty) || e.rpmPenalty < 0) errs.push('rpmPenalty must be >= 0');
  }
  return errs;
}
