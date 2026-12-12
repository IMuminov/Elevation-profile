// Calibration features (PLAN Part 9, pure): what each fill-up interval asks of the engine, split into the six causes the
// fit scales. Every feature is the GALLONS the prior truck model assigns to that cause, so each multiplier θ has the
// prior 1 and the six are comparable. Work is counted exactly as the model burns it: over the steps where the engine is
// pulling (net road demand above zero); coasting steps burn idle only, so θ = 1 reproduces the Part 8 model's total.
import { fuelPowerW, fullLoadFactor, idleFuelWatts, willansSlope } from '../truck/physics/fuelModel';
import type { TruckProfile } from '../truck/physics/profile';
import { roadForces } from '../truck/physics/roadResistance';
import { effectiveMass } from '../truck/physics/roadResistance';
import { fuelWattsToGalPerH } from '../truck/physics/units';
import type { TraceParams, TraceSegment } from '../truck/simulation/drivenTrace';

export const FEATURES = ['aero', 'roll', 'climb', 'kinetic', 'idle', 'move'] as const;
export type FeatureKey = (typeof FEATURES)[number];
/** One value per feature, in FEATURES order. */
export type FeatureVec = number[];

export const FEATURE_TEXT: Record<FeatureKey, { label: string; unit: string; what: string }> = {
  aero: { label: 'Air drag', unit: '× model', what: 'Wind resistance (the truck\'s CdA, with wind and air density). 1.00 = the model\'s figure.' },
  roll: { label: 'Rolling resistance', unit: '× model', what: 'Tyres on the road (m·g·Crr, more when wet). 1.00 = the model.' },
  climb: { label: 'Climbing (engine efficiency)', unit: '× model', what: 'Fuel per unit of climbing work: it sets how efficiently the engine turns fuel into motion. Above 1.00 = burns more than the model.' },
  kinetic: { label: 'Speeding up', unit: '× model', what: 'Fuel to get the truck back up to speed after every slowdown (stop-and-go).' },
  idle: { label: 'Idling', unit: 'gal/h', what: 'Fuel burned at idle: standing with the engine on, and rolling with no load on the engine (coasting downhill or slowing down).' },
  move: { label: 'Engine base load while rolling', unit: 'gal/h', what: 'The engine\'s own fuel and accessories while the truck is moving, before any road load.' },
};

/** Gallons per joule at the wheels: 1 / (drivetrain efficiency × engine slope × J per gallon). */
export function galPerWheelJoule(p: TruckProfile): number {
  const slope = p.efficiency.kind === 'constant' ? p.efficiency.eta : willansSlope(p);
  return 1 / (p.drivetrainEfficiency * slope * p.dieselJPerGal);
}

/** Gallons per hour the accessories add while the engine runs under way (aux power through the engine's slope). */
export function auxGalPerH(p: TruckProfile): number {
  if (p.efficiency.kind === 'constant') return fuelWattsToGalPerH(p.auxPowerW / p.efficiency.eta, p.dieselJPerGal);
  return fuelWattsToGalPerH(fuelPowerW(p, p.auxPowerW) - idleFuelWatts(p), p.dieselJPerGal);
}

/** Prior rates the two hour features are scaled by (gal/h). */
export const idleRate = (p: TruckProfile): number => p.idleFuelGalPerH;
export const moveRate = (p: TruckProfile): number => p.idleFuelGalPerH + auxGalPerH(p);

/**
 * Joules of road work by cause over the steps where the engine pulls, and seconds moving and standing. `coastS` is the
 * part of `movingS` with no load on the engine (coasting, braking, a zero speed): the model burns idle fuel only there,
 * not idle + accessories, so those seconds count at the idle rate.
 */
export interface WorkSums {
  aeroJ: number; rollJ: number; climbJ: number; kineticJ: number; movingS: number; standingS: number; coastS: number;
  /** The part of `movingS` with no load on the engine while in gear (fast enough): the model burns nothing there. */
  cutoffS: number;
}
export const emptyWork = (): WorkSums => ({ aeroJ: 0, rollJ: 0, climbJ: 0, kineticJ: 0, movingS: 0, standingS: 0, coastS: 0, cutoffS: 0 });

export function addWork(a: WorkSums, b: WorkSums): WorkSums {
  return {
    aeroJ: a.aeroJ + b.aeroJ, rollJ: a.rollJ + b.rollJ, climbJ: a.climbJ + b.climbJ, kineticJ: a.kineticJ + b.kineticJ,
    movingS: a.movingS + b.movingS, standingS: a.standingS + b.standingS, coastS: a.coastS + b.coastS,
    cutoffS: (a.cutoffS ?? 0) + (b.cutoffS ?? 0),
  };
}

/** One segment's work at the given mass (kg). Uses the same forces as the model: wind, density, wet road, yaw drag. */
export function segmentWork(seg: TraceSegment, profile: TruckProfile, massKg: number, params: Pick<TraceParams, 'yawDragK' | 'wetCrrFactor' | 'maxAccelMps2' | 'cutoffMinMps'>): WorkSums {
  const w = emptyWork();
  const meff = effectiveMass(massKg, profile.rotatingMassFraction);
  const crrFactor = seg.crrFactor ?? (seg.wet ? params.wetCrrFactor : 1);
  for (let i = 0; i < seg.dt.length; i++) {
    const dt = seg.dt[i]!;
    if (!seg.moving[i]) { w.standingS += dt; continue; }
    if (!(dt > 0)) continue;
    w.movingS += dt;
    const v0 = seg.v0[i]!, v1 = seg.v1[i]!, vm = (v0 + v1) / 2;
    if (vm <= 0) { w.coastS += dt; continue; } // the model runs a zero speed at idle
    const f = roadForces({
      massKg, speedMps: vm, gradeFraction: seg.grade[i]!, crr: profile.crr, cdA: profile.cdA, airDensity: seg.rho,
      headwindMps: seg.headMps, crosswindMps: seg.crossMps, yawDragK: params.yawDragK, crrFactor, accelMps2: 0,
    });
    if (!f) { w.coastS += dt; continue; }
    const d = vm * dt;
    // the model limits the acceleration (GPS speed jumps); unclamped this is ½·m_eff·(v₁² − v₀²)
    const accel = Math.max(-params.maxAccelMps2, Math.min(params.maxAccelMps2, (v1 - v0) / dt));
    const kineticJ = meff * accel * vm * dt;
    const demandN = f.roll + f.aero + f.grade + kineticJ / d;
    if (demandN <= 0) { // coasting: the model burns idle only, or nothing in gear (fuel cut-off)
      if (vm >= params.cutoffMinMps) w.cutoffS += dt; else w.coastS += dt;
      continue;
    }
    // the model never burns more than the engine's rated power: scale the work to what that power can do
    const wheelW = demandN * vm, ceilingW = (profile.ratedPowerW - profile.auxPowerW) * profile.drivetrainEfficiency;
    const cap = wheelW > ceilingW ? Math.max(0, ceilingW) / wheelW : 1;
    // near full power the engine burns more per unit of work (model audit M8): the work counts that much more, and the
    // accessories' share of that extra (the move feature has them at the base rate only) is carried by the work too
    const lf = fullLoadFactor(profile, (cap * wheelW) / profile.drivetrainEfficiency + profile.auxPowerW);
    const k = cap * lf + (profile.auxPowerW * (lf - 1) * profile.drivetrainEfficiency) / wheelW;
    w.aeroJ += k * f.aero * d; w.rollJ += k * f.roll * d; w.climbJ += k * f.grade * d; w.kineticJ += k * kineticJ;
  }
  return w;
}

/** The six features (gallons at the prior) from summed work and the hours of idle (standing, engine on). */
export function featureVec(w: WorkSums, idleExtraS: number, profile: TruckProfile): FeatureVec {
  const g = galPerWheelJoule(profile);
  return [
    w.aeroJ * g, w.rollJ * g, w.climbJ * g, w.kineticJ * g,
    ((w.standingS + w.coastS + idleExtraS) / 3600) * idleRate(profile),
    ((w.movingS - w.coastS - (w.cutoffS ?? 0)) / 3600) * moveRate(profile),
  ];
}
