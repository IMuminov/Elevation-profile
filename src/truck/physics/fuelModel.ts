import { TRUCK_MODEL, validateProfile, type TruckProfile } from './profile';
import { effectiveMass, roadForces, type RoadForces } from './roadResistance';
import { fuelWattsToGalPerH, galPerHToFuelWatts, mpgFrom, mpsToMph } from './units';

export type OperatingState =
  | 'propulsion'
  | 'lowLoad'
  | 'powerLimited'
  | 'coasting'
  | 'possibleCutoff'
  | 'brakingRequired'
  | 'idle'
  | 'unavailable';

export interface FuelInput {
  speedMps: number;
  gradeFraction: number;
  accelMps2?: number;
  /** Override profile mass (kg). */
  massKg?: number;
  /** Engine speed, if known (enables the RPM term). */
  rpm?: number;
  /** True only when the drivetrain is known to be engaged (fuel cutoff possible). Unknown = false. */
  drivetrainEngaged?: boolean;
  /** Known stopped engine state; missing means a modeled running engine, not a measurement. */
  engineRunning?: boolean;
  /** Achievable engine power ceiling (W); defaults to profile.ratedPowerW. */
  maxEnginePowerW?: number;
  /** Trip model (Part 8): air density now (kg/m³; default the profile's), wind along and across the heading (m/s;
   *  head positive = against), the yaw drag prior and the wet-road factor on the rolling coefficient. All default to
   *  "still air, dry road", which leaves every existing result unchanged. */
  airDensity?: number;
  headwindMps?: number;
  crosswindMps?: number;
  yawDragK?: number;
  crrFactor?: number;
}

export interface FuelResult {
  state: OperatingState;
  /** null only when unavailable. Never negative, NaN or Infinity. */
  fuelGalPerH: number | null;
  /** null at zero speed, zero fuel (cutoff) or unavailable. */
  mpg: number | null;
  speedMph: number | null;
  forces: RoadForces | null;
  /** Wheel power the road demands (may be negative). */
  requiredWheelPowerW: number | null;
  /** Wheel power actually deliverable (capped when power limited; 0 when the demand is negative). */
  achievedWheelPowerW: number | null;
  enginePowerW: number | null;
  reason?: string;
}

const unavailable = (reason: string): FuelResult => ({
  state: 'unavailable',
  fuelGalPerH: null,
  mpg: null,
  speedMph: null,
  forces: null,
  requiredWheelPowerW: null,
  achievedWheelPowerW: null,
  enginePowerW: null,
  reason,
});

/** Fuel power at zero brake power (W): friction/pumping at idle. */
export const idleFuelWatts = (p: TruckProfile): number => galPerHToFuelWatts(p.idleFuelGalPerH, p.dieselJPerGal);

/** Inverse slope of the Willans line (brake W per fuel W above idle). */
export function willansSlope(p: TruckProfile): number {
  if (p.efficiency.kind !== 'willans') return NaN;
  return p.efficiency.refPowerW / (p.efficiency.refPowerW / p.efficiency.etaRef - idleFuelWatts(p));
}

/** Multiplier on the variable fuel near full power (model audit M8): 1 up to `fullLoadFrom` of rated power. */
export function fullLoadFactor(p: TruckProfile, enginePowerW: number): number {
  if (p.efficiency.kind !== 'willans' || !(p.ratedPowerW > 0)) return 1;
  const x = (enginePowerW / p.ratedPowerW - TRUCK_MODEL.fullLoadFrom) / (1 - TRUCK_MODEL.fullLoadFrom);
  return x > 0 ? 1 + TRUCK_MODEL.fullLoadPenalty * Math.min(1, x) ** 2 : 1;
}

/** Fuel energy rate (W) for a brake power ≥ 0. Willans: F0 + P·rpmFactor·loadFactor/slope. Constant η: P/η (idle floor). */
export function fuelPowerW(p: TruckProfile, enginePowerW: number, rpm?: number): number {
  const P = Math.max(0, enginePowerW);
  const e = p.efficiency;
  if (e.kind === 'constant') return Math.max(P / e.eta, idleFuelWatts(p));
  let rpmFactor = 1;
  if (rpm !== undefined && Number.isFinite(rpm) && rpm > 0) {
    rpmFactor = 1 + e.rpmPenalty * ((rpm - e.rpmBest) / e.rpmBest) ** 2;
  }
  return idleFuelWatts(p) + (P * rpmFactor * fullLoadFactor(p, P)) / willansSlope(p);
}

/** Brake power (W) that burns the given fuel power at no RPM penalty and below the full-load range (where flat-road
 *  calibration works); inverse of fuelPowerW there. */
export function enginePowerForFuelW(p: TruckProfile, fuelW: number): number {
  const e = p.efficiency;
  if (e.kind === 'constant') return fuelW * e.eta;
  return Math.max(0, (fuelW - idleFuelWatts(p)) * willansSlope(p));
}

/** Overall efficiency (brake/fuel) at a given brake power; null when brake power ≤ 0. */
export function efficiencyAt(p: TruckProfile, enginePowerW: number, rpm?: number): number | null {
  if (!(enginePowerW > 0)) return null;
  return enginePowerW / fuelPowerW(p, enginePowerW, rpm);
}

export function evaluateFuel(p: TruckProfile, i: FuelInput): FuelResult {
  const errs = validateProfile(p);
  if (errs.length) return unavailable(`invalid profile: ${errs[0]}`);
  const mass = i.massKg ?? p.massKg;
  if (!Number.isFinite(i.speedMps) || i.speedMps < 0) return unavailable('invalid speed');
  const forces = roadForces({
    massKg: mass,
    speedMps: i.speedMps,
    gradeFraction: i.gradeFraction,
    crr: p.crr,
    cdA: p.cdA,
    airDensity: i.airDensity ?? p.airDensity,
    headwindMps: i.headwindMps, crosswindMps: i.crosswindMps, yawDragK: i.yawDragK, crrFactor: i.crrFactor,
    accelMps2: i.accelMps2,
    effectiveMassKg: effectiveMass(mass, p.rotatingMassFraction),
  });
  if (!forces) return unavailable('invalid road-load input');
  const speedMph = mpsToMph(i.speedMps);
  const gph = (fuelW: number): number => fuelWattsToGalPerH(fuelW, p.dieselJPerGal);
  const base = { speedMph, forces, requiredWheelPowerW: forces.wheelPowerW };

  if (i.speedMps === 0) {
    return { ...base, state: 'idle', fuelGalPerH: i.engineRunning === false ? 0 : p.idleFuelGalPerH, mpg: null, achievedWheelPowerW: 0, enginePowerW: 0 };
  }

  const wheelW = forces.wheelPowerW;
  if (wheelW < 0) {
    // No regenerative braking: negative demand is absorbed by engine drag / retarder / service brakes.
    const withinDrag = -wheelW <= TRUCK_MODEL.coastBrakeCapacityW;
    const cutoff = i.drivetrainEngaged === true;
    const fuelGph = cutoff ? 0 : p.idleFuelGalPerH;
    const state: OperatingState = !withinDrag ? 'brakingRequired' : cutoff ? 'possibleCutoff' : 'coasting';
    return { ...base, state, fuelGalPerH: fuelGph, mpg: mpgFrom(speedMph, fuelGph), achievedWheelPowerW: 0, enginePowerW: 0 };
  }

  const required = wheelW / p.drivetrainEfficiency + p.auxPowerW;
  const ceiling = i.maxEnginePowerW ?? p.ratedPowerW;
  const limited = required > ceiling;
  const engineW = limited ? Math.max(ceiling, 0) : required;
  const achieved = limited ? Math.max(0, (engineW - p.auxPowerW) * p.drivetrainEfficiency) : wheelW;
  const fuelGph = gph(fuelPowerW(p, engineW, i.rpm));
  const state: OperatingState = limited
    ? 'powerLimited'
    : engineW < TRUCK_MODEL.lowLoadFraction * p.ratedPowerW
      ? 'lowLoad'
      : 'propulsion';
  return { ...base, state, fuelGalPerH: fuelGph, mpg: mpgFrom(speedMph, fuelGph), achievedWheelPowerW: achieved, enginePowerW: engineW };
}

export interface TripLeg {
  miles: number;
  gallons: number;
}

/** Fuel economy over legs is total miles / total gallons (never the mean of MPGs). */
export function aggregateTrip(legs: readonly TripLeg[]): { miles: number; gallons: number; mpg: number | null } {
  let miles = 0;
  let gallons = 0;
  for (const l of legs) {
    if (Number.isFinite(l.miles) && l.miles >= 0 && Number.isFinite(l.gallons) && l.gallons >= 0) {
      miles += l.miles;
      gallons += l.gallons;
    }
  }
  return { miles, gallons, mpg: gallons > 0 ? miles / gallons : null };
}
