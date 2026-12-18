import { DRIVETRAIN } from '../config';
import { TRUCK_MODEL, type TruckProfile } from './profile';
import { effectiveMass, roadForces } from './roadResistance';
import {
  chooseGear, tractiveForce, type Drivetrain, type Gear,
} from './transmissionModel';

export interface VehicleState {
  speedMps: number;
  gear: number;
  /** Remaining torque-interrupt time of the current shift (s). */
  shiftTimerS: number;
  /** Seconds since the last shift. */
  dwellS: number;
}

export interface StepInput {
  gradeFraction: number;
  /** Speed the controller tries to hold/reach (m/s). */
  targetSpeedMps: number;
  dtS: number;
  massKg?: number;
  /** Air density here (kg/m³); default the profile's. */
  airDensity?: number;
  /** Multiplier on Crr here (cold tyres, model audit M7); default 1. */
  crrFactor?: number;
  /** Wind along (positive = against) and across the heading at the truck's height (m/s), and the yaw drag prior.
   *  Default still air. */
  headwindMps?: number;
  crosswindMps?: number;
  yawDragK?: number;
  /** Above the target the engine stops pulling; the brakes hold the speed only above target + this (m/s). Default 0. */
  overspeedMps?: number;
}

export interface StepResult {
  state: VehicleState;
  accelMps2: number;
  distanceM: number;
  rpm: number;
  /** Road-load force at the start of the step (N); may be negative downhill. */
  resistanceN: number;
  tractiveN: number;
  /** Service/engine-brake force needed to follow the target on a descent (N). No regeneration. */
  brakeN: number;
  brakePowerW: number;
  /** True when braking demand exceeds the retarder/engine-brake prior: the model makes NO claim of safe descent. */
  serviceBrakeRequired: boolean;
  /** Demanded force exceeded what the engine can deliver. */
  powerLimited: boolean;
  shifted: boolean;
  reducedFidelity: boolean;
  gearSource: Gear['source'];
}

/** At the target (within this, m/s) the engine still holds the speed on a level road; the band starts above it. */
const HOLD_TOLERANCE_MPS = 0.1;

export const initialState = (speedMps = 0, gear = 1): VehicleState => ({ speedMps, gear, shiftTimerS: 0, dwellS: 0 });

/** One explicit step (keep dtS ≤ ~1 s). Returns null for invalid input. */
export function stepVehicle(dt: Drivetrain, profile: TruckProfile, s: VehicleState, i: StepInput): StepResult | null {
  const mass = i.massKg ?? profile.massKg;
  if (![s.speedMps, i.gradeFraction, i.targetSpeedMps, i.dtS, mass].every(Number.isFinite)) return null;
  if (i.dtS <= 0 || mass <= 0 || s.speedMps < 0 || i.targetSpeedMps < 0) return null;
  const v = s.speedMps;
  const meff = effectiveMass(mass, profile.rotatingMassFraction);
  const road = (a: number) =>
    roadForces({
      massKg: mass, speedMps: v, gradeFraction: i.gradeFraction, crr: profile.crr, cdA: profile.cdA,
      airDensity: i.airDensity ?? profile.airDensity, crrFactor: i.crrFactor, accelMps2: a, effectiveMassKg: meff,
      headwindMps: i.headwindMps, crosswindMps: i.crosswindMps, yawDragK: i.yawDragK,
    });
  const r0 = road(0);
  if (!r0) return null;
  const band = Math.max(0, i.overspeedMps ?? 0);
  const demandAt = (speedMps: number) => {
    const clampA = (a: number): number => Math.max(-DRIVETRAIN.maxDecelMps2, Math.min(DRIVETRAIN.maxAccelMps2, a));
    if (band > 0) {
      // under the target the engine pulls but never brakes; from the target to target + band neither engine nor
      // brakes act; above that the brakes hold the speed at target + band
      if (speedMps <= i.targetSpeedMps + HOLD_TOLERANCE_MPS) return Math.max(0, r0.total + meff * clampA((i.targetSpeedMps - speedMps) / DRIVETRAIN.speedTauS));
      const ceiling = i.targetSpeedMps + band;
      if (speedMps <= ceiling) return 0;
      return Math.min(0, r0.total + meff * clampA((ceiling - speedMps) / DRIVETRAIN.speedTauS));
    }
    return r0.total + meff * clampA((i.targetSpeedMps - speedMps) / DRIVETRAIN.speedTauS);
  };
  const demand = demandAt(v);
  const dwellS = s.dwellS + i.dtS;
  // Account for speed lost while an uphill upshift interrupts torque.
  const postShiftSpeedMps = Math.max(0, v - (Math.max(0, r0.total) / meff) * DRIVETRAIN.shiftDelayS);
  const choice = chooseGear(dt, profile, {
    speedMps: v, requiredForceN: demand, currentGear: s.gear, dwellS: s.dwellS,
    postShift: { speedMps: postShiftSpeedMps, requiredForceN: demandAt(postShiftSpeedMps) },
  });
  const gear = choice.gear;
  // A launch from rest engages the clutch: no torque interrupt below walking pace.
  const shiftTimer = choice.shifted && v > 0.5 ? DRIVETRAIN.shiftDelayS : s.shiftTimerS;
  const t = tractiveForce(dt, profile, gear, v);
  const engagedFraction = 1 - Math.min(i.dtS, shiftTimer) / i.dtS;
  const avail = t.forceN * engagedFraction;
  const tractive = Math.max(0, Math.min(demand, avail));
  const brakeN = demand < 0 ? -demand : 0;
  const net = tractive - r0.total - brakeN;
  let accel = net / meff;
  let vNew = Math.max(0, v + accel * i.dtS);
  // Stationary on a climb the brakes hold the truck: it never rolls backwards in this model.
  if (v === 0 && accel < 0) { vNew = 0; accel = 0; }
  if (vNew === 0 && v > 0) accel = -v / i.dtS;
  const state: VehicleState = {
    speedMps: vNew,
    gear: gear.gear,
    shiftTimerS: Math.max(0, shiftTimer - i.dtS),
    dwellS: choice.shifted ? 0 : dwellS,
  };
  return {
    state, accelMps2: accel, distanceM: ((v + vNew) / 2) * i.dtS, rpm: t.rpm, resistanceN: r0.total, tractiveN: tractive,
    brakeN, brakePowerW: brakeN * v, serviceBrakeRequired: brakeN * v > TRUCK_MODEL.coastBrakeCapacityW,
    powerLimited: demand > avail + 1e-6 && demand > 0, shifted: choice.shifted,
    reducedFidelity: dt.reducedFidelity || t.fallback, gearSource: gear.source,
  };
}

export interface Sustainable {
  speedMps: number;
  gear: number | null;
  /** True when engine power, not the speed cap, limits the speed. */
  powerLimited: boolean;
  reducedFidelity: boolean;
}

/**
 * Highest steady speed (≤ maxSpeedMps) the best usable gear can hold on a constant grade. A measured speed above
 * this is a transient (decelerating truck), not an impossible observation. Downhill there is no power limit.
 */
export function sustainableSpeed(
  dt: Drivetrain, profile: TruckProfile, gradeFraction: number,
  opts: { massKg?: number; maxSpeedMps?: number; airDensity?: number } = {},
): Sustainable {
  const mass = opts.massKg ?? profile.massKg;
  const vMax = opts.maxSpeedMps ?? DRIVETRAIN.searchMaxSpeedMps;
  const step = DRIVETRAIN.searchStepMps;
  const sorted = [...dt.gears].sort((a, b) => a.gear - b.gear);
  for (let v = vMax; v > 0; v -= step) {
    const r = roadForces({
      massKg: mass, speedMps: v, gradeFraction, crr: profile.crr, cdA: profile.cdA, airDensity: opts.airDensity ?? profile.airDensity,
    });
    if (!r) break;
    let best: { gear: Gear; f: number; fb: boolean } | null = null;
    for (const g of sorted) {
      const t = tractiveForce(dt, profile, g, v);
      if (!t.inWindow && !t.fallback) continue;
      if (!best || t.forceN > best.f) best = { gear: g, f: t.forceN, fb: t.fallback };
    }
    if (best && (r.total <= 0 || best.f >= r.total)) {
      return { speedMps: v, gear: best.gear.gear, powerLimited: v < vMax - 1e-9, reducedFidelity: dt.reducedFidelity || best.fb };
    }
  }
  return { speedMps: 0, gear: null, powerLimited: true, reducedFidelity: dt.reducedFidelity };
}
