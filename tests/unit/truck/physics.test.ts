import { describe, expect, it } from 'vitest';
import { TRUCK } from '../../../src/truck/config';
import {
  G, gradePctToFraction, hpToWatts, kgToLb, lbToKg, lbftToNm, metersToMiles, mphToMps, mpsToMph, nmToLbft,
  wattsToHp, mpgFrom, fuelWattsToGalPerH, galPerHToFuelWatts, milesToMeters,
} from '../../../src/truck/physics/units';
import { defaultProfile, validateProfile } from '../../../src/truck/physics/profile';
import { effectiveMass, gradeAngle, roadForces } from '../../../src/truck/physics/roadResistance';
import { aggregateTrip, evaluateFuel } from '../../../src/truck/physics/fuelModel';
import { calibrateMeasuredFlat, isFlatReference } from '../../../src/truck/physics/calibration';

const M55 = lbToKg(55_000);
const load = (grade: number, mph = 70, mass = M55, accelMps2?: number) =>
  roadForces({ massKg: mass, speedMps: mphToMps(mph), gradeFraction: grade, crr: 0.0055, cdA: 5.5, airDensity: 1.225, accelMps2 });

describe('units', () => {
  it('uses exact constants and round-trips', () => {
    expect(mphToMps(70)).toBeCloseTo(31.2928, 4);
    expect(mpsToMph(mphToMps(63))).toBeCloseTo(63, 10);
    expect(lbToKg(55_000)).toBeCloseTo(24947.58, 1);
    expect(kgToLb(lbToKg(123))).toBeCloseTo(123, 10);
    expect(hpToWatts(1)).toBe(745.7);
    expect(wattsToHp(hpToWatts(455))).toBeCloseTo(455, 10);
    expect(nmToLbft(lbftToNm(1650))).toBeCloseTo(1650, 8);
    expect(metersToMiles(milesToMeters(5))).toBeCloseTo(5, 10);
    expect(milesToMeters(1)).toBeCloseTo(1609.344, 6);
    expect(gradePctToFraction(6)).toBe(0.06);
    expect(G).toBe(9.80665);
    expect(galPerHToFuelWatts(fuelWattsToGalPerH(1e5, 135e6), 135e6)).toBeCloseTo(1e5, 6);
  });
  it('MPG is null for bad inputs', () => {
    expect(mpgFrom(0, 5)).toBeNull();
    expect(mpgFrom(60, 0)).toBeNull();
    expect(mpgFrom(NaN, 5)).toBeNull();
    expect(mpgFrom(60, 10)).toBe(6);
  });
});

describe('road resistance', () => {
  it('grade sign and angle', () => {
    expect(gradeAngle(0)).toBe(0);
    expect(gradeAngle(1)).toBeCloseTo(Math.PI / 4, 12);
    expect(gradeAngle(-0.05)).toBeLessThan(0);
    expect(load(0.03)?.grade).toBeGreaterThan(0);
    expect(load(-0.03)?.grade).toBeLessThan(0);
    expect(load(0.05)?.roll).toBeLessThan(load(0)?.roll ?? 0); // cos θ
  });
  it('+1 % and +2 % at 55,000 lb, 70 mph ≈ 102.7 / 205.3 wheel hp from gravity', () => {
    const hp = (g: number): number => wattsToHp((load(g)?.grade ?? 0) * mphToMps(70));
    expect(hp(0.01)).toBeCloseTo(102.7, 0);
    expect(hp(0.02)).toBeCloseTo(205.3, 0);
  });
  it('force monotonic in grade and mass', () => {
    let prev = -Infinity;
    for (const g of [-0.06, -0.02, 0, 0.02, 0.06]) {
      const f = load(g)?.total ?? NaN;
      expect(f).toBeGreaterThan(prev);
      prev = f;
    }
    expect(load(0.02, 70, 30_000)?.total ?? 0).toBeGreaterThan(load(0.02, 70, 20_000)?.total ?? 0);
  });
  it('aero ∝ v², aero power ∝ v³', () => {
    const a = load(0, 30);
    const b = load(0, 60);
    expect(a && b).toBeTruthy();
    if (!a || !b) return;
    expect(b.aero / a.aero).toBeCloseTo(4, 10);
    expect((b.aero * mphToMps(60)) / (a.aero * mphToMps(30))).toBeCloseTo(8, 10);
  });
  it('acceleration uses effective mass; zero speed gives zero power', () => {
    const f = roadForces({
      massKg: 1000, speedMps: 10, gradeFraction: 0, crr: 0, cdA: 0, airDensity: 1.2, accelMps2: 1,
      effectiveMassKg: effectiveMass(1000, 0.05),
    });
    expect(f?.accel).toBeCloseTo(1050, 8);
    const z = load(0.03, 0);
    expect(z?.wheelPowerW).toBe(0);
    expect(z?.aero).toBe(0);
  });
  it('rejects invalid input', () => {
    expect(load(NaN)).toBeNull();
    expect(load(0, -5)).toBeNull();
    expect(load(0, 70, 0)).toBeNull();
    expect(load(0, 70, M55, Infinity)).toBeNull();
  });
});

describe('profile', () => {
  it('defaults are valid and historical trip is evidence only', () => {
    const p = defaultProfile();
    expect(validateProfile(p)).toEqual([]);
    expect(p.calibration.mode).toBe('historicalTrip');
    expect(isFlatReference(p)).toBe(false);
  });
  it('rejects non-finite and out-of-range values', () => {
    const p = defaultProfile();
    expect(validateProfile({ ...p, massKg: NaN })).not.toEqual([]);
    expect(validateProfile({ ...p, crr: 0.5 })).not.toEqual([]);
    expect(validateProfile({ ...p, cdA: -1 })).not.toEqual([]);
    expect(validateProfile({ ...p, drivetrainEfficiency: 1.2 })).not.toEqual([]);
  });
});

describe('fuel model', () => {
  const p = defaultProfile();
  const at = (mph: number, grade: number, drivetrainEngaged?: boolean) =>
    evaluateFuel(p, { speedMps: mphToMps(mph), gradeFraction: grade, drivetrainEngaged });

  it('level cruise is propulsion with finite fuel and MPG', () => {
    const r = at(65, 0);
    expect(r.state).toBe('propulsion');
    expect(r.fuelGalPerH).toBeGreaterThan(0);
    expect(r.mpg).toBeGreaterThan(3);
    expect(r.mpg).toBeLessThan(15);
  });
  it('zero speed: idle, MPG null', () => {
    const r = at(0, 0.02);
    expect(r.state).toBe('idle');
    expect(r.mpg).toBeNull();
    expect(r.fuelGalPerH).toBe(p.idleFuelGalPerH);
  });
  it('fuel is never negative on descents; states reflect coasting/braking', () => {
    for (const g of [-0.01, -0.02, -0.04, -0.06, -0.1]) {
      for (const eng of [false, true]) {
        const f = at(65, g, eng).fuelGalPerH;
        expect(f).not.toBeNull();
        expect(f ?? -1).toBeGreaterThanOrEqual(0);
        expect(Number.isNaN(f)).toBe(false);
      }
    }
    expect(at(65, -0.03).state).toBe('coasting');
    expect(at(65, -0.03, true).state).toBe('possibleCutoff');
    expect(at(65, -0.03, true).fuelGalPerH).toBe(0);
    expect(at(65, -0.12).state).toBe('brakingRequired');
  });
  it('steep climb is power limited and achieved power is capped', () => {
    const r = at(65, 0.08);
    expect(r.state).toBe('powerLimited');
    expect(r.achievedWheelPowerW ?? Infinity).toBeLessThan(r.requiredWheelPowerW ?? 0);
    expect(r.enginePowerW ?? Infinity).toBeLessThanOrEqual(p.ratedPowerW + 1e-6);
  });
  it('fuel rises with grade; low load reported near idle power', () => {
    expect(at(65, 0.02).fuelGalPerH ?? 0).toBeGreaterThan(at(65, 0).fuelGalPerH ?? Infinity);
    expect(at(10, 0).state).toBe('lowLoad');
  });
  it('constant-η fallback works', () => {
    const c = { ...p, efficiency: { kind: 'constant', eta: 0.4 } as const };
    const r = evaluateFuel(c, { speedMps: mphToMps(65), gradeFraction: 0 });
    expect(r.fuelGalPerH ?? 0).toBeGreaterThan(0);
  });
  it('invalid input gives structured unavailable, no NaN', () => {
    const bad = evaluateFuel({ ...p, massKg: NaN }, { speedMps: 20, gradeFraction: 0 });
    for (const r of [at(NaN, 0), at(-1, 0), at(60, NaN), bad]) {
      expect(r.state).toBe('unavailable');
      expect(r.fuelGalPerH).toBeNull();
      expect(r.mpg).toBeNull();
    }
  });
  it('trip aggregation: 100 mi @ 4 + 100 mi @ 12 = 33.333 gal, 6 MPG', () => {
    const t = aggregateTrip([{ miles: 100, gallons: 100 / 4 }, { miles: 100, gallons: 100 / 12 }]);
    expect(t.gallons).toBeCloseTo(33.333, 3);
    expect(t.mpg).toBeCloseTo(6, 10);
    expect(aggregateTrip([]).mpg).toBeNull();
  });
});

describe('calibration', () => {
  const fx = TRUCK.flatFixture;
  const run = () => calibrateMeasuredFlat(defaultProfile(), { speedMph: fx.mph, mpg: fx.mpg, massKg: M55 });

  it('flat fixture reproduces 8 MPG / 8.75 gal/h at 70 mph, 55,000 lb', () => {
    const c = run();
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.galPerH).toBeCloseTo(8.75, 10);
    expect(isFlatReference(c.profile)).toBe(true);
    const r = evaluateFuel(c.profile, { speedMps: mphToMps(70), gradeFraction: 0, massKg: M55 });
    expect(r.fuelGalPerH ?? 0).toBeCloseTo(8.75, 3);
    expect(r.mpg ?? 0).toBeCloseTo(8, 3);
  });
  it('historical mode fits nothing and is not a flat reference', () => {
    const p = defaultProfile();
    expect(p.crr).toBe(TRUCK.priors.crr);
    expect(p.cdA).toBe(TRUCK.priors.cdA);
    expect(p.calibration.isFlatReference).toBe(false);
    expect(p.calibration.mode).not.toBe('measuredFlat');
  });
  it('rejects impossible combinations', () => {
    const base = defaultProfile();
    expect(calibrateMeasuredFlat(base, { speedMph: 70, mpg: 1, massKg: M55 }).ok).toBe(false);
    expect(calibrateMeasuredFlat(base, { speedMph: 70, mpg: 40, massKg: M55 }).ok).toBe(false);
    expect(calibrateMeasuredFlat(base, { speedMph: NaN, mpg: 8, massKg: M55 }).ok).toBe(false);
    expect(calibrateMeasuredFlat(base, { speedMph: 70, mpg: 8, massKg: M55, rollingShare: 1 }).ok).toBe(false);
    expect(calibrateMeasuredFlat(base, { speedMph: 0, mpg: 8, massKg: M55 }).ok).toBe(false);
  });
});
