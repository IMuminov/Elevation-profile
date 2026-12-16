import { describe, expect, it } from 'vitest';
import { calibrateMeasuredFlat } from '../../../src/truck/physics/calibration';
import { defaultProfile, type TruckProfile } from '../../../src/truck/physics/profile';
import { defaultDrivetrain } from '../../../src/truck/physics/transmissionModel';
import { lbToKg, mphToMps, M_PER_MILE } from '../../../src/truck/physics/units';
import { sustainableSpeed } from '../../../src/truck/physics/vehicleDynamics';
import {
  FlatCache, flatEquivalent, flatKey, flatTerrain, remainingForecast, simAt, simulateRoute, terrainImpact,
  updatedForecast, type SimOptions,
} from '../../../src/truck/simulation';
import { TRUCK_SIM } from '../../../src/truck/config';
import { buildTruckTerrain } from '../../../src/truck/terrain';

const dt = defaultDrivetrain();
const M55 = lbToKg(55_000);
const flatProfile = (): TruckProfile => {
  const r = calibrateMeasuredFlat(defaultProfile(), { speedMph: 70, mpg: 8, massKg: M55 });
  if (!r.ok) throw new Error(r.reason);
  return r.profile;
};
const profile = flatProfile();
const V70 = mphToMps(70);
const opts: SimOptions = { targetSpeedMps: V70 };

/** Clean synthetic terrain: elevation = f(distance), sampled every 25 m (no noise). */
function terrainOf(lengthM: number, f: (d: number) => number, stepM = 25) {
  const d: number[] = [];
  const e: number[] = [];
  for (let x = 0; x <= lengthM + 1e-9; x += 25) { d.push(x); e.push(f(x)); }
  return buildTruckTerrain({ d, e, lengthM }, { stepM });
}
const grade = (pct: number) => (x: number) => (x * pct) / 100;
const hill = (lengthM: number, rise: number) => (x: number) =>
  (rise / 2) * (1 - Math.cos((2 * Math.PI * x) / lengthM));
const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

describe('flat 500 mile fixture', () => {
  const lengthM = 500 * M_PER_MILE;
  // at sea level: the fixture's 8 MPG is defined in standard sea-level air (the route's density follows its elevation)
  const sim = simulateRoute(terrainOf(lengthM, () => 0), profile, dt, opts);
  it('62.5 gal, 8 MPG, about 7 h 9 min at steady 70 mph', () => {
    expect(sim.status).toBe('complete');
    expect(sim.totals.fuelGal).toBeCloseTo(62.5, 0);
    expect(rel(sim.totals.fuelGal, 62.5)).toBeLessThan(0.005);
    expect(sim.totals.mpg ?? 0).toBeCloseTo(8, 1);
    const h = sim.totals.movingTimeS / 3600;
    expect(h).toBeGreaterThan(7.1);
    expect(h).toBeLessThan(7.17);
    expect(Math.abs(sim.totals.movingTimeS - lengthM / V70)).toBeLessThan(30);
  });
  it('speed never leaves the target, nothing is power-limited or braking', () => {
    expect(Math.max(...sim.speedMps)).toBeLessThan(V70 + 0.05);
    expect(Math.min(...sim.speedMps)).toBeGreaterThan(V70 - 0.05);
    expect(sim.powerLimitedSpans).toHaveLength(0);
    expect(sim.brakingSpans).toHaveLength(0);
  });
  it('labels ETA as moving time and the target as hypothetical without limits', () => {
    expect(sim.etaLabel).toMatch(/Moving time only/);
    expect(sim.coverage.hypotheticalTarget).toBe(true);
    expect(sim.etaLabel).toMatch(/hypothetical/);
  });
  it('cumulative arrays are monotone Float64Arrays and match the totals', () => {
    expect(sim.timeS).toBeInstanceOf(Float64Array);
    for (let i = 1; i < sim.distance.length; i += 997) {
      expect(sim.timeS[i]!).toBeGreaterThanOrEqual(sim.timeS[i - 1]!);
      expect(sim.fuelGal[i]!).toBeGreaterThanOrEqual(sim.fuelGal[i - 1]!);
    }
    expect(sim.fuelGal[sim.fuelGal.length - 1]).toBe(sim.totals.fuelGal);
  });
});

describe('terrain cases', () => {
  const flat = simulateRoute(terrainOf(10_000, () => 0), profile, dt, opts);

  it('sustained 6 % climb: power-limited, slower and thirstier than flat', () => {
    const sim = simulateRoute(terrainOf(10_000, grade(6)), profile, dt, opts);
    expect(sim.status).toBe('complete');
    expect(sim.powerLimitedSpans.length).toBeGreaterThan(0);
    expect(sim.totals.movingTimeS).toBeGreaterThan(flat.totals.movingTimeS * 1.3);
    expect(sim.totals.fuelGal).toBeGreaterThan(flat.totals.fuelGal * 2);
    expect(sim.speedMps[sim.speedMps.length - 1]!).toBeLessThan(V70 - 5);
  });

  it('reduced sustainable speed: settles near sustainableSpeed for the grade', () => {
    const sim = simulateRoute(terrainOf(15_000, grade(5)), profile, dt, opts);
    const sus = sustainableSpeed(dt, profile, 0.05);
    expect(sus.speedMps).toBeLessThan(V70);
    expect(Math.abs(sim.speedMps[sim.speedMps.length - 1]! - sus.speedMps)).toBeLessThan(2);
  });

  it('downhill: runs up to the overspeed band, then brakes; no regeneration; no fuel in gear (cut-off)', () => {
    const sim = simulateRoute(terrainOf(10_000, grade(-5)), profile, dt, opts);
    const band = mphToMps(TRUCK_SIM.descentOverspeedMph);
    expect(sim.brakingSpans.length).toBeGreaterThan(0);
    expect(sim.totals.fuelGal).toBeLessThan(flat.totals.fuelGal * 0.25);
    expect(sim.totals.fuelGal).toBeGreaterThanOrEqual(0);
    expect(Math.max(...sim.speedMps)).toBeGreaterThan(V70 + band * 0.8);
    expect(Math.max(...sim.speedMps)).toBeLessThan(V70 + band + 0.3);
  });

  it('with no overspeed band the speed is held at the target and the descent still burns no fuel', () => {
    const sim = simulateRoute(terrainOf(10_000, grade(-5)), profile, dt, { ...opts, descentOverspeedMps: 0, drivetrainEngaged: true });
    expect(Math.max(...sim.speedMps)).toBeLessThan(V70 + 1);
    expect(sim.totals.fuelGal).toBeLessThan(0.05);
  });

  it('rolling hills cost less fuel with the overspeed band than braking to the target (model audit M4)', () => {
    const t = terrainOf(40_000, hill(4_000, 50));
    const held = simulateRoute(t, profile, dt, { ...opts, descentOverspeedMps: 0 });
    const rolled = simulateRoute(t, profile, dt, opts);
    expect(rolled.totals.fuelGal).toBeLessThan(held.totals.fuelGal);
  });

  it('never runs over a known speed limit on a descent', () => {
    const lim = mphToMps(70);
    const sim = simulateRoute(terrainOf(10_000, grade(-5)), profile, dt, { ...opts, speedLimits: [{ startM: 0, endM: 10_000, mps: lim }] });
    expect(Math.max(...sim.speedMps)).toBeLessThan(lim + 0.5);
  });

  it('thinner air at altitude: less fuel on the same flat road at 2,000 m (model audit M2)', () => {
    const low = simulateRoute(terrainOf(20_000, () => 0), profile, dt, opts);
    const high = simulateRoute(terrainOf(20_000, () => 2_000), profile, dt, opts);
    const cold = simulateRoute(terrainOf(20_000, () => 0), profile, dt, { ...opts, seaLevelTempC: -10 });
    expect(high.totals.fuelGal).toBeLessThan(low.totals.fuelGal * 0.92);
    expect(cold.totals.fuelGal).toBeGreaterThan(low.totals.fuelGal * 1.03);
  });

  it('steep long descent flags service brakes (no claim of safe descent)', () => {
    const sim = simulateRoute(terrainOf(10_000, grade(-8)), profile, dt, opts);
    expect(sim.serviceBrakeSpans.length).toBeGreaterThan(0);
  });

  it('mixed terrain: finite, positive, MPG = miles / gallons', () => {
    const sim = simulateRoute(terrainOf(40_000, hill(20_000, 300)), profile, dt, opts);
    expect(sim.status).toBe('complete');
    expect(sim.totals.fuelGal).toBeGreaterThan(0);
    expect(sim.totals.mpg).toBeCloseTo(sim.totals.distanceM / M_PER_MILE / sim.totals.fuelGal, 9);
    for (const x of [...sim.speedMps, ...sim.fuelGal, ...sim.timeS]) expect(Number.isFinite(x)).toBe(true);
  });
});

describe('continuous state', () => {
  it('a climb after flat road does not reset speed to the target', () => {
    const t = terrainOf(8_000, (x) => (x < 2_000 ? 0 : ((x - 2_000) * 7) / 100));
    const sim = simulateRoute(t, profile, dt, opts);
    const first = sim.distance.findIndex((d) => d >= 4_000);
    const iClimb = sim.distance.findIndex((d) => d >= 2_000);
    // speed decays gradually: no node-to-node jump above 1 m/s (25 m steps)
    for (let i = 1; i < sim.speedMps.length; i++) {
      expect(Math.abs(sim.speedMps[i]! - sim.speedMps[i - 1]!)).toBeLessThan(1);
    }
    expect(sim.speedMps[iClimb + 2]!).toBeGreaterThan(sim.speedMps[first]!);
  });

  it('a low initial speed accelerates gradually towards the target', () => {
    const sim = simulateRoute(terrainOf(12_000, () => 0), profile, dt, { ...opts, initialSpeedMps: 10 });
    expect(sim.initialSpeedMps).toBe(10);
    expect(sim.speedMps[1]!).toBeLessThan(12.5); // < ~1 m/s² over the first 25 m
    expect(sim.speedMps[sim.speedMps.length - 1]!).toBeGreaterThan(20);
    expect(sim.speedMps[sim.speedMps.length - 1]!).toBeLessThanOrEqual(V70 + 0.1);
  });

  it('anticipates a known limit drop and honours it', () => {
    const limits = [{ startM: 6_000, endM: 10_000, mps: mphToMps(45) }];
    const sim = simulateRoute(terrainOf(10_000, () => 0), profile, dt, { ...opts, speedLimits: limits });
    expect(sim.coverage.hypotheticalTarget).toBe(false);
    expect(sim.coverage.speedLimitKnownFraction).toBeCloseTo(0.4, 1);
    const at = simAt(sim, 5_950);
    expect(at!.speedMps).toBeLessThan(V70 - 1); // already slowing before the sign
    expect(sim.totals.maxOverLimitMps).toBeLessThan(1);
    expect(sim.speedMps[sim.speedMps.length - 1]!).toBeLessThan(mphToMps(45) + 0.5);
  });

  it('end-speed constraint is planned for', () => {
    const sim = simulateRoute(terrainOf(5_000, () => 0), profile, dt, { ...opts, endSpeedMps: 10 });
    expect(sim.speedMps[sim.speedMps.length - 1]!).toBeLessThan(12);
  });
});

describe('termination and invalid input', () => {
  it('a very steep grade is a slow power-limited crawl, not a stall', () => {
    const sim = simulateRoute(terrainOf(5_000, grade(40)), profile, dt, opts);
    expect(sim.status).toBe('complete');
    expect(sim.totals.avgSpeedMps).toBeLessThan(3);
    expect(sim.powerLimitedSpans.length).toBeGreaterThan(0);
  });
  it('a truck that cannot move stalls instead of looping for ever', () => {
    const weak = { ...profile, ratedPowerW: 15_000 };
    const sim = simulateRoute(terrainOf(5_000, grade(10)), weak, dt, opts);
    expect(['stalled', 'guard']).toContain(sim.status);
    expect(sim.totals.distanceM).toBeLessThan(5_000);
    expect(Number.isFinite(sim.totals.fuelGal)).toBe(true);
  });
  it('cancellation returns a partial aborted result', () => {
    const sim = simulateRoute(terrainOf(5_000, () => 0), profile, dt, { ...opts, signal: { aborted: true } });
    expect(sim.status).toBe('aborted');
  });
  it('rejects bad target, profile and tiny terrain', () => {
    const t = terrainOf(1_000, () => 0);
    expect(simulateRoute(t, profile, dt, { targetSpeedMps: 0 }).status).toBe('invalid');
    expect(simulateRoute(t, profile, dt, { targetSpeedMps: NaN }).status).toBe('invalid');
    expect(simulateRoute(t, { ...profile, massKg: -1 }, dt, opts).status).toBe('invalid');
    expect(simulateRoute(terrainOf(0, () => 0), profile, dt, opts).status).toBe('invalid');
  });
  it('missing elevation is treated as unknown (zero grade) and lowers coverage', () => {
    const t = terrainOf(4_000, () => 0);
    for (let i = 40; i < 80; i++) { t.responsiveGrade[i] = NaN; t.fuelGrade[i] = NaN; t.sustainedGrade[i] = NaN; t.quality[i] = 'unavailable'; }
    const sim = simulateRoute(t, profile, dt, opts);
    expect(sim.status).toBe('complete');
    expect(sim.coverage.unavailableM).toBeGreaterThan(900);
    expect(sim.coverage.terrainUsableFraction).toBeLessThan(0.8);
  });
});

describe('step-size convergence (clean synthetic cases, 1 % tolerance)', () => {
  const cases: Array<[string, (d: number) => number]> = [
    ['flat', () => 0],
    ['5 % climb', grade(5)],
    ['smooth hills', hill(12_000, 200)],
  ];
  for (const [name, f] of cases) {
    it(`${name}: default integration step (0.5 s) vs 0.125 s`, () => {
      const t = terrainOf(24_000, f);
      const coarse = simulateRoute(t, profile, dt, { ...opts, maxDtS: TRUCK_SIM.maxDtS });
      const fine = simulateRoute(t, profile, dt, { ...opts, maxDtS: 0.125 });
      expect(rel(coarse.totals.fuelGal, fine.totals.fuelGal)).toBeLessThan(0.01);
      expect(rel(coarse.totals.movingTimeS, fine.totals.movingTimeS)).toBeLessThan(0.01);
    });
    it(`${name}: terrain step 25 m vs 100 m`, () => {
      const a = simulateRoute(terrainOf(24_000, f, 25), profile, dt, opts);
      const b = simulateRoute(terrainOf(24_000, f, 100), profile, dt, opts);
      expect(rel(b.totals.fuelGal, a.totals.fuelGal)).toBeLessThan(0.01);
      expect(rel(b.totals.movingTimeS, a.totals.movingTimeS)).toBeLessThan(0.01);
    });
  }
});

describe('flat counterfactual and terrain impact', () => {
  const t = terrainOf(40_000, hill(40_000, 400)); // up 400 m then down 400 m: equal endpoints
  const actual = simulateRoute(t, profile, dt, opts);

  it('equal endpoint elevations still give nonzero (positive) terrain impact', () => {
    expect(Math.abs(t.elevation[0]! - t.elevation[t.elevation.length - 1]!)).toBeLessThan(0.5);
    const impact = terrainImpact(actual, flatEquivalent(t, profile, dt, opts));
    expect(impact).not.toBeNull();
    expect(impact!.fuelGal).toBeGreaterThan(0.2);
    expect(impact!.complete).toBe(true);
    expect(impact!.label).toMatch(/not a measured loss/);
  });
  it('flat versus flat is zero impact', () => {
    const f = flatEquivalent(t, profile, dt, opts);
    const impact = terrainImpact(f, f);
    expect(impact!.fuelGal).toBe(0);
    expect(impact!.timeS).toBe(0);
  });
  it('a pure descent has a modelled saving (negative impact)', () => {
    const d = terrainOf(10_000, grade(-3));
    const impact = terrainImpact(simulateRoute(d, profile, dt, opts), flatEquivalent(d, profile, dt, opts));
    expect(impact!.fuelGal).toBeLessThan(0);
  });
  it('flat equivalent matches simulating flatTerrain and is cached', () => {
    const cache = new FlatCache();
    const a = flatEquivalent(t, profile, dt, opts, cache);
    expect(flatEquivalent(t, profile, dt, opts, cache)).toBe(a);
    expect(cache.size).toBe(1);
    const direct = simulateRoute(flatTerrain(t), profile, dt, opts);
    expect(a.totals.fuelGal).toBe(direct.totals.fuelGal);
    flatEquivalent(t, profile, dt, { ...opts, targetSpeedMps: mphToMps(60) }, cache);
    expect(cache.size).toBe(2);
    expect(flatKey(t, profile, opts)).not.toBe(flatKey(t, profile, { ...opts, targetSpeedMps: mphToMps(60) }));
    expect(flatKey(t, profile, opts)).not.toBe(flatKey(t, { ...profile, crr: 0.006 }, opts));
  });
  it('cache is bounded and aborted runs are not cached', () => {
    const cache = new FlatCache(2);
    for (const mph of [50, 55, 60]) flatEquivalent(t, profile, dt, { targetSpeedMps: mphToMps(mph) }, cache);
    expect(cache.size).toBe(2);
    const c2 = new FlatCache();
    flatEquivalent(t, profile, dt, { ...opts, signal: { aborted: true } }, c2);
    expect(c2.size).toBe(0);
  });
});

describe('remaining forecast', () => {
  const t = terrainOf(20_000, hill(20_000, 150));
  const sim = simulateRoute(t, profile, dt, opts);

  it('remaining at start = totals, at end = 0, additive everywhere', () => {
    const r0 = remainingForecast(sim, 0)!;
    expect(r0.remainingFuelGal).toBeCloseTo(sim.totals.fuelGal, 9);
    expect(r0.remainingTimeS).toBeCloseTo(sim.totals.movingTimeS, 9);
    const end = remainingForecast(sim, 20_000)!;
    expect(end.remainingFuelGal).toBeCloseTo(0, 9);
    for (const p of [1_000, 7_777, 13_333]) {
      const r = remainingForecast(sim, p)!;
      const here = simAt(sim, p)!;
      expect(r.remainingFuelGal + here.fuelGal).toBeCloseTo(sim.totals.fuelGal, 9);
      expect(r.remainingDistanceM).toBeCloseTo(20_000 - p, 6);
    }
  });
  it('interpolates inside a segment', () => {
    const a = simAt(sim, 1_000)!;
    const b = simAt(sim, 1_025)!;
    const mid = simAt(sim, 1_012.5)!;
    expect(mid.fuelGal).toBeCloseTo((a.fuelGal + b.fuelGal) / 2, 9);
    expect(mid.timeS).toBeCloseTo((a.timeS + b.timeS) / 2, 9);
  });
  it('progress past the end is clamped, bad input is null', () => {
    expect(remainingForecast(sim, 1e9)!.remainingFuelGal).toBe(0);
    expect(remainingForecast(sim, NaN)).toBeNull();
    expect(remainingForecast(simulateRoute(t, profile, dt, { targetSpeedMps: 0 }), 10)).toBeNull();
  });
  it('updated total = tracked + remaining only with enough coverage; original kept', () => {
    const here = simAt(sim, 10_000)!;
    const good = { fuelGal: here.fuelGal * 1.05, distanceM: 10_000, coveredS: 900, gapS: 30 };
    const u = updatedForecast(sim, good, 10_000)!;
    expect(u.withheldReason).toBeNull();
    expect(u.updatedTotalFuelGal).toBeCloseTo(good.fuelGal + u.remaining.remainingFuelGal, 9);
    expect(u.originalFuelGal).toBe(sim.totals.fuelGal);
    expect(u.updatedMpg).toBeGreaterThan(0);

    const gappy = updatedForecast(sim, { ...good, coveredS: 100, gapS: 800 }, 10_000)!;
    expect(gappy.updatedTotalFuelGal).toBeNull();
    expect(gappy.withheldReason).toMatch(/gaps/);
    expect(gappy.originalFuelGal).toBe(sim.totals.fuelGal);

    const off = updatedForecast(sim, { ...good, distanceM: 4_000 }, 10_000)!;
    expect(off.updatedTotalFuelGal).toBeNull();
  });
  it('low terrain coverage withholds the updated total', () => {
    const lowCov = { ...sim, coverage: { ...sim.coverage, terrainUsableFraction: 0.3 } };
    const u = updatedForecast(lowCov, { fuelGal: 1, distanceM: 10_000, coveredS: 900, gapS: 0 }, 10_000)!;
    expect(u.updatedTotalFuelGal).toBeNull();
  });
});
