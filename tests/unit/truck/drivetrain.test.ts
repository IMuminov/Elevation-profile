import { describe, expect, it } from 'vitest';
import { DRIVETRAIN, TRUCK } from '../../../src/truck/config';
import { availableHp, availablePowerW, hpFromTorque, torqueNm } from '../../../src/truck/physics/engineModel';
import { defaultProfile } from '../../../src/truck/physics/profile';
import {
  approximateGears, chooseGear, defaultDrivetrain, engineRpm, observedGears, wheelRpm,
  type Drivetrain,
} from '../../../src/truck/physics/transmissionModel';
import { initialState, stepVehicle, sustainableSpeed, type VehicleState } from '../../../src/truck/physics/vehicleDynamics';
import { lbToKg, mphToMps, nmToLbft, wattsToHp } from '../../../src/truck/physics/units';

const rev = TRUCK.priors.tireRevPerMile;
const profile = defaultProfile();
const full = defaultDrivetrain();
const rpmAt = (mph: number, gear: number): number => {
  const g = observedGears().find((x) => x.gear === gear);
  if (!g) throw new Error('no gear');
  return engineRpm(mphToMps(mph), g.ratio, rev);
};

describe('engine model', () => {
  it('hp = lb-ft × rpm / 5252 and power is capped at rated', () => {
    expect(hpFromTorque(1650, 1400)).toBeCloseTo(439.8, 1);
    expect(nmToLbft(torqueNm(1200))).toBeCloseTo(1650, 3);
    expect(availableHp(1800, profile.ratedPowerW)).toBeCloseTo(455, 6);
    expect(availablePowerW(1400, profile.ratedPowerW)).toBeLessThan(profile.ratedPowerW);
    expect(wattsToHp(availablePowerW(1000, profile.ratedPowerW))).toBeCloseTo(hpFromTorque(1650, 1000), 1);
  });
  it('is safe for bad / out-of-range rpm', () => {
    expect(torqueNm(0)).toBe(0);
    expect(torqueNm(Number.NaN)).toBe(0);
    expect(torqueNm(DRIVETRAIN.governedRpm + 100)).toBe(0);
    expect(availablePowerW(1200, Number.NaN)).toBe(0);
  });
});

describe('transmission RPM', () => {
  it('reproduces reported RPM within rounding at corrected ground speeds', () => {
    expect(Math.abs(rpmAt(62, 12) - 1200)).toBeLessThanOrEqual(10);
    expect(Math.abs(rpmAt(66.7, 12) - 1300)).toBeLessThanOrEqual(10);
    expect(Math.abs(rpmAt(57.2, 11) - 1400)).toBeLessThanOrEqual(10);
    expect(Math.abs(rpmAt(66.7, 11) - 1650)).toBeLessThanOrEqual(10);
  });
  it('uses 70 mph ground speed directly for the RPM prediction', () => {
    expect(Math.round(rpmAt(70, 12))).toBe(1360);
    expect(Math.round(rpmAt(70, 11))).toBe(1722);
  });
  it('flags the 75 indicated mph observation as an outlier', () => {
    const obs = TRUCK.rpmObservations.find((o) => o.indicatedMph === 75);
    expect(obs?.groundMph).toBeCloseTo(71.5, 6);
    expect(obs?.excluded).toBe(true);
    expect(Math.round(rpmAt(71.5, 12))).toBe(1389);
  });
  it('wheel rpm = ground mph × rev/mi / 60 and ratios ≈ 2.26 / 2.85', () => {
    expect(wheelRpm(mphToMps(60), rev)).toBeCloseTo((60 * rev) / 60, 6);
    const [g12, g11] = observedGears();
    expect(g12?.ratio).toBeCloseTo(2.26, 2);
    expect(g11?.ratio).toBeCloseTo(2.85, 2);
  });
  it('lower gears are marked approximate and ordered', () => {
    const g = approximateGears();
    expect(g).toHaveLength(12);
    expect(g.filter((x) => x.source === 'approximate')).toHaveLength(10);
    const sorted = [...g].sort((a, b) => a.gear - b.gear);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i - 1]?.ratio ?? 0).toBeGreaterThan(sorted[i]?.ratio ?? 99);
  });
});

function run(dtn: Drivetrain, grade: number, target: number, startMph: number, startGear: number, secs: number, mass?: number) {
  let s: VehicleState = initialState(mphToMps(startMph), startGear);
  const out: { rpm: number; gear: number; shifted: boolean; v: number }[] = [];
  for (let t = 0; t < secs; t += 0.5) {
    const r = stepVehicle(dtn, profile, s, { gradeFraction: grade, targetSpeedMps: target, dtS: 0.5, massKg: mass });
    if (!r) throw new Error('invalid step');
    s = r.state;
    out.push({ rpm: r.rpm, gear: s.gear, shifted: r.shifted, v: s.speedMps });
  }
  return { s, out };
}

describe('gear selection and dynamics', () => {
  it('cruises 70 mph flat in 12th with RPM inside bounds and no hunting', () => {
    const { out } = run(full, 0, mphToMps(70), 70, 12, 600);
    expect(out.filter((o) => o.shifted).length).toBe(0);
    expect(out.every((o) => o.rpm >= DRIVETRAIN.minRpm && o.rpm <= DRIVETRAIN.maxRpm)).toBe(true);
    expect(out[0]?.gear).toBe(12);
  });
  it('does not hunt on a constant grade from a wrong start gear', () => {
    for (const grade of [0.02, 0.04]) {
      const { out } = run(full, grade, mphToMps(55), 55, 8, 600);
      expect(out.filter((o) => o.shifted).length).toBeLessThanOrEqual(6);
      expect(out.slice(-200).filter((o) => o.shifted).length).toBe(0);
    }
  });
  it('downshifts on a steep climb', () => {
    const steep = chooseGear(full, profile, { speedMps: mphToMps(45), requiredForceN: 11000, currentGear: 12, dwellS: 0 });
    expect(steep.gear.gear).toBeLessThan(12);
    const { out } = run(full, 0.06, mphToMps(60), 60, 12, 120, lbToKg(80_000));
    expect(out[out.length - 1]?.gear).toBeLessThan(12);
  });
  it('launches from rest without NaN/Infinity and accelerates', () => {
    let s = initialState(0, 12);
    for (let i = 0; i < 40; i++) {
      const r = stepVehicle(full, profile, s, { gradeFraction: 0, targetSpeedMps: 20, dtS: 0.5 });
      if (!r) throw new Error('step failed');
      expect(Number.isFinite(r.accelMps2) && Number.isFinite(r.tractiveN) && Number.isFinite(r.rpm)).toBe(true);
      if (i === 0) {
        expect(r.accelMps2).toBeGreaterThan(0);
        expect(r.state.gear).toBe(1);
      }
      s = r.state;
    }
    expect(s.speedMps).toBeGreaterThan(10);
  });
  it('does not roll backwards when stalled on a too-steep grade, and rejects invalid input', () => {
    const r = stepVehicle(full, profile, initialState(0, 1), { gradeFraction: 0.5, targetSpeedMps: 5, dtS: 1, massKg: lbToKg(80_000) });
    expect(r?.state.speedMps).toBe(0);
    expect(stepVehicle(full, profile, initialState(0, 1), { gradeFraction: 0, targetSpeedMps: 5, dtS: 0 })).toBeNull();
    expect(stepVehicle(full, profile, initialState(Number.NaN, 1), { gradeFraction: 0, targetSpeedMps: 5, dtS: 1 })).toBeNull();
  });
  it('missing lower ratios fall back to power-limited reduced fidelity', () => {
    const obs = defaultDrivetrain({ observedOnly: true });
    expect(obs.reducedFidelity).toBe(true);
    const r = stepVehicle(obs, profile, initialState(mphToMps(10), 11), { gradeFraction: 0, targetSpeedMps: 20, dtS: 0.5 });
    expect(r?.reducedFidelity).toBe(true);
    expect(r && r.accelMps2 > 0 && Number.isFinite(r.tractiveN)).toBe(true);
    const g = stepVehicle(full, profile, initialState(mphToMps(60), 12), { gradeFraction: 0, targetSpeedMps: mphToMps(60), dtS: 0.5 });
    expect(g?.gearSource).toBe('observed');
    expect(g?.reducedFidelity).toBe(false);
  });
});

describe('sustainable speed', () => {
  it('drops on +4 % and +6 % (power limited), more at 80,000 lb', () => {
    const flat = sustainableSpeed(full, profile, 0);
    const g4 = sustainableSpeed(full, profile, 0.04);
    const g6 = sustainableSpeed(full, profile, 0.06);
    expect(flat.powerLimited).toBe(false);
    expect(g4.powerLimited && g6.powerLimited).toBe(true);
    expect(g4.speedMps).toBeLessThan(flat.speedMps);
    expect(g6.speedMps).toBeLessThan(g4.speedMps);
    expect(g4.speedMps).toBeLessThan(mphToMps(70));
    expect(g6.speedMps).toBeGreaterThan(mphToMps(15));
    const heavy = sustainableSpeed(full, profile, 0.04, { massKg: lbToKg(80_000) });
    expect(heavy.speedMps).toBeLessThan(g4.speedMps);
  });
  it('is not limited downhill and is 0 on an impossible grade', () => {
    expect(sustainableSpeed(full, profile, -0.06).powerLimited).toBe(false);
    expect(sustainableSpeed(full, profile, 0.5, { massKg: lbToKg(80_000) }).speedMps).toBe(0);
  });
});

describe('transients and descents', () => {
  it('a measured speed above sustainable decelerates smoothly (not impossible)', () => {
    const r = stepVehicle(full, profile, initialState(mphToMps(70), 12), {
      gradeFraction: 0.06, targetSpeedMps: mphToMps(70), dtS: 1, massKg: lbToKg(80_000),
    });
    expect(r).not.toBeNull();
    expect(r?.powerLimited).toBe(true);
    expect(r?.accelMps2).toBeLessThan(0);
    expect(Number.isFinite(r?.state.speedMps)).toBe(true);
  });
  it('descent demands braking (no regeneration) and makes no safe-descent claim', () => {
    const r = stepVehicle(full, profile, initialState(mphToMps(60), 12), {
      gradeFraction: -0.06, targetSpeedMps: mphToMps(60), dtS: 1, massKg: lbToKg(80_000),
    });
    expect(r?.tractiveN).toBe(0);
    expect(r?.brakeN).toBeGreaterThan(0);
    expect(r?.brakePowerW).toBeGreaterThan(0);
    expect(r?.serviceBrakeRequired).toBe(true);
    expect(Math.abs(r?.accelMps2 ?? 1)).toBeLessThan(1e-9);
  });
  it('shift delay interrupts torque', () => {
    const r = stepVehicle(full, profile, initialState(mphToMps(30), 12), { gradeFraction: 0.03, targetSpeedMps: mphToMps(30), dtS: 0.5 });
    expect(r?.shifted).toBe(true);
    expect(r?.tractiveN).toBe(0);
  });
});
