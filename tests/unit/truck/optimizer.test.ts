import { describe, expect, it } from 'vitest';
import { calibrateMeasuredFlat } from '../../../src/truck/physics/calibration';
import { defaultProfile, type TruckProfile } from '../../../src/truck/physics/profile';
import { defaultDrivetrain } from '../../../src/truck/physics/transmissionModel';
import { lbToKg, mphToMps, M_PER_MILE } from '../../../src/truck/physics/units';
import {
  SimulationCache, bestScenario, compareScenarios, computeScenarios, describeComparison, evaluateScenarios,
  hashOf, simKey, speedRange, type ScenarioOutcome,
} from '../../../src/truck/simulation';
import { buildTruckTerrain } from '../../../src/truck/terrain';
import { TRUCK_SIM } from '../../../src/truck/config';
import { handleScenarioRequest } from '../../../src/truck/worker/handler';
import type { ScenarioResponse } from '../../../src/truck/worker/protocol';
import { SimulationClient, type WorkerLike } from '../../../src/truck/worker/simulationClient';

const dt = defaultDrivetrain();
const cal = calibrateMeasuredFlat(defaultProfile(), { speedMph: 70, mpg: 8, massKg: lbToKg(55_000) });
if (!cal.ok) throw new Error(cal.reason);
const profile: TruckProfile = cal.profile;

function terrainOf(lengthM: number, f: (d: number) => number, stepM = 100) {
  const d: number[] = [];
  const e: number[] = [];
  for (let x = 0; x <= lengthM + 1e-9; x += 100) { d.push(x); e.push(f(x)); }
  return buildTruckTerrain({ d, e, lengthM }, { stepM });
}
const hills = (x: number) => 150 * Math.sin(x / 8_000);

const out = (speedMph: number, fuelGal: number, timeS: number): ScenarioOutcome => ({ speedMph, fuelGal, timeS });

describe('financials (pure)', () => {
  const f = { dieselPricePerGal: 4 };
  const ref = out(70, 62.5, 7 * 3600);
  it('slower, saves fuel, takes longer: matches the spec wording', () => {
    const sel = out(65, 56.5, 7 * 3600 + 33 * 60); // 6 gal × $4 = $24
    const c = compareScenarios(ref, sel, f)!;
    expect(c.moneySaved).toBeCloseTo(24, 6);
    expect(c.extraHours).toBeCloseTo(33 / 60, 6);
    expect(c.savingsPerExtraHour).toBeCloseTo(24 / (33 / 60), 6);
    expect(c.sentence).toBe('At 65 mph you could save $24 in fuel and spend 33 minutes more driving than at 70 mph.');
  });
  it('slower but costs more fuel (unusual) and takes longer', () => {
    const c = compareScenarios(ref, out(55, 66.5, 8 * 3600), f)!;
    expect(c.moneySaved).toBeCloseTo(-16, 6);
    expect(c.sentence).toBe('At 55 mph you could spend $16 more on fuel and spend 1 hour more driving than at 70 mph.');
    expect(c.savingsPerExtraHour).toBeCloseTo(-16, 6);
  });
  it('faster, uses more fuel, arrives sooner', () => {
    const c = compareScenarios(ref, out(75, 68.5, 7 * 3600 - 20 * 60), f)!;
    expect(c.sentence).toBe('At 75 mph you could spend $24 more on fuel and spend 20 minutes less driving than at 70 mph.');
    expect(c.savingsPerExtraHour).toBeNull();
  });
  it('faster and saves fuel (unusual modelled case)', () => {
    const c = compareScenarios(ref, out(75, 60.5, 7 * 3600 - 10 * 60), f)!;
    expect(c.sentence).toMatch(/save \$8\.00 in fuel and spend 10 minutes less driving/);
  });
  it('near-zero time and fuel differences are described as the same and never divide by ~0', () => {
    const c = compareScenarios(ref, out(69, 62.5, 7 * 3600 + 5), f)!;
    expect(c.savingsPerExtraHour).toBeNull();
    expect(c.sentence).toMatch(/about the same/);
    const d = compareScenarios(ref, out(69, 56.5, 7 * 3600 + 5), f)!;
    expect(d.sentence).toBe('At 69 mph you could save $24 in fuel with about the same driving time as at 70 mph.');
    expect(Number.isFinite(d.moneySaved)).toBe(true);
  });
  it('identical or non-finite input', () => {
    expect(describeComparison(ref, ref, f)).toMatch(/reference speed/);
    expect(compareScenarios(ref, out(65, NaN, 1), f)).toBeNull();
    expect(compareScenarios(ref, out(65, 50, 1), { dieselPricePerGal: NaN })).toBeNull();
  });
  it('best scenario per mode; hourly value changes the balanced winner only', () => {
    const list = [out(60, 55, 8 * 3600), out(65, 58, 7.5 * 3600), out(70, 62.5, 7 * 3600)];
    expect(bestScenario(list, 'fuel', f)?.speedMph).toBe(60);
    expect(bestScenario(list, 'time', f)?.speedMph).toBe(70);
    expect(bestScenario(list, 'balanced', { dieselPricePerGal: 4 })?.speedMph).toBe(60);
    expect(bestScenario(list, 'balanced', { dieselPricePerGal: 4, hourlyTimeValue: 100 })?.speedMph).toBe(70);
    expect(bestScenario([], 'fuel', f)).toBeNull();
  });
});

describe('speed range and cache', () => {
  it('slider range', () => {
    expect(speedRange(55, 75, 5)).toEqual([55, 60, 65, 70, 75]);
    expect(speedRange()).toHaveLength(21);
    expect(speedRange(70, 60)).toEqual([]);
  });
  it('keys differ with every input and the LRU is bounded', () => {
    const base = { routeId: 'r', elevationVersion: 'e1', profileHash: hashOf(profile), speedMph: 65, settings: 's' };
    const k = simKey(base);
    expect(simKey({ ...base, routeId: 'r2' })).not.toBe(k);
    expect(simKey({ ...base, elevationVersion: 'e2' })).not.toBe(k);
    expect(simKey({ ...base, modelVersion: 'v9' })).not.toBe(k);
    expect(simKey({ ...base, speedMph: 66 })).not.toBe(k);
    expect(simKey({ ...base, settings: 't' })).not.toBe(k);
    expect(hashOf({ ...profile, massKg: 1 })).not.toBe(hashOf(profile));
    const cache = new SimulationCache(3);
    const sim = handleScenarioRequest({
      kind: 'scenarios', version: 1, terrain: terrainOf(2_000, () => 0), profile, drivetrain: dt, base: {}, speedsMph: [70],
    });
    if (!sim.ok) throw new Error(sim.error);
    for (let i = 0; i < 10; i++) cache.set(`k${i}`, sim.sims[0]!);
    expect(cache.size).toBe(3);
    expect(cache.get('k0')).toBeUndefined();
    expect(cache.get('k9')).toBeDefined();
    cache.set('abort', { ...sim.sims[0]!, status: 'aborted' });
    expect(cache.get('abort')).toBeUndefined();
  });
});

describe('scenarios share inputs; only the target changes', () => {
  const terrain = terrainOf(60_000, hills);
  const keyBase = { routeId: 'r', elevationVersion: 'e', profileHash: hashOf(profile), settings: '' };
  const runner = (calls: number[][]) => async (speeds: number[]) => {
    calls.push(speeds);
    const r = handleScenarioRequest({ kind: 'scenarios', version: 1, terrain, profile, drivetrain: dt, base: {}, speedsMph: speeds });
    return r.ok ? r.sims : null;
  };

  it('computes, caches, and only runs missing speeds', async () => {
    const calls: number[][] = [];
    const cache = new SimulationCache();
    const a = (await computeScenarios({ keyBase, speedsMph: [55, 60, 65, 70, 75], cache, run: runner(calls) }))!;
    expect(a.map((s) => s.speedMph)).toEqual([55, 60, 65, 70, 75]);
    expect(calls).toEqual([[55, 60, 65, 70, 75]]);
    const b = (await computeScenarios({ keyBase, speedsMph: [60, 62, 70], cache, run: runner(calls) }))!;
    expect(calls[1]).toEqual([62]);
    expect(b.map((s) => s.speedMph)).toEqual([60, 62, 70]);
    expect(b[0]!.sim).toBe(a[1]!.sim);
    await computeScenarios({ keyBase, speedsMph: [60, 62, 70], cache, run: runner(calls) });
    expect(calls).toHaveLength(2); // all cached
  });
  it('distinct targets, monotone time, same distance, hypothetical labelling', async () => {
    const s = (await computeScenarios({ keyBase, speedsMph: [55, 65, 75], cache: new SimulationCache(), run: runner([]) }))!;
    for (const x of s) {
      expect(x.complete).toBe(true);
      expect(x.hypothetical).toBe(true);
      expect(x.sim.totals.distanceM).toBeCloseTo(60_000, 0);
      // descents may run up to the overspeed band over the target (model audit M4), never more
      expect(x.achievedAvgMph).toBeLessThanOrEqual(x.targetMph + TRUCK_SIM.descentOverspeedMph);
    }
    expect(s[0]!.timeS).toBeGreaterThan(s[1]!.timeS);
    expect(s[1]!.timeS).toBeGreaterThan(s[2]!.timeS);
    expect(s[0]!.fuelGal).toBeLessThan(s[2]!.fuelGal); // slower burns less here
  });
  it('known legal limits take precedence and clear the hypothetical label', () => {
    const limited = handleScenarioRequest({
      kind: 'scenarios', version: 1, terrain, profile, drivetrain: dt,
      base: { speedLimits: [{ startM: 0, endM: 60_000, mps: mphToMps(60) }] }, speedsMph: [60, 75],
    });
    if (!limited.ok) throw new Error(limited.error);
    expect(limited.sims[0]!.coverage.hypotheticalTarget).toBe(false);
    expect(limited.sims[1]!.totals.movingTimeS).toBeCloseTo(limited.sims[0]!.totals.movingTimeS, -1);
  });
  it('price and time-value changes never rerun physics; the sign of savings is right', async () => {
    const calls: number[][] = [];
    const cache = new SimulationCache();
    const sc = (await computeScenarios({ keyBase, speedsMph: [55, 65, 70, 75], cache, run: runner(calls) }))!;
    const e1 = evaluateScenarios(sc, { dieselPricePerGal: 3 });
    const e2 = evaluateScenarios(sc, { dieselPricePerGal: 6, hourlyTimeValue: 80 });
    expect(calls).toHaveLength(1);
    expect(e1.reference?.speedMph).toBe(70);
    const slow1 = e1.comparisons.find((c) => c.scenario.speedMph === 55)!.comparison!;
    const slow2 = e2.comparisons.find((c) => c.scenario.speedMph === 55)!.comparison!;
    expect(slow1.moneySaved).toBeGreaterThan(0);
    expect(slow1.extraHours).toBeGreaterThan(0);
    expect(slow2.moneySaved / slow1.moneySaved).toBeCloseTo(2, 6);
    const fast = e1.comparisons.find((c) => c.scenario.speedMph === 75)!.comparison!;
    expect(fast.moneySaved).toBeLessThan(0);
    expect(fast.extraHours).toBeLessThan(0);
    expect(e1.best.time?.speedMph).toBe(75);
    expect(e1.best.fuel?.speedMph).toBe(55);
    expect(e2.best.balanced?.speedMph).not.toBe(55); // $80/h of driving time outweighs the fuel saving
  });
  it('a superseded run (null) is not cached', async () => {
    const cache = new SimulationCache();
    const r = await computeScenarios({ keyBase, speedsMph: [65], cache, run: async () => null });
    expect(r).toBeNull();
    expect(cache.size).toBe(0);
  });
});

describe('worker client', () => {
  const payload = (speeds: number[]) => ({
    terrain: terrainOf(5_000, () => 0), profile, drivetrain: dt, base: {}, speedsMph: speeds,
  });
  class FakeWorker implements WorkerLike {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    posted: Array<{ version: number; speedsMph: number[] }> = [];
    terminated = false;
    postMessage(m: unknown): void { this.posted.push(m as { version: number; speedsMph: number[] }); }
    terminate(): void { this.terminated = true; }
    reply(version: number, speeds: number[]): void {
      const r = handleScenarioRequest({ kind: 'scenarios', version, ...payload(speeds) });
      this.onmessage?.({ data: r as ScenarioResponse });
    }
  }

  it('falls back to the main thread without Workers', async () => {
    const c = new SimulationClient(null);
    const sims = await c.run(payload([65, 70]));
    expect(sims).toHaveLength(2);
    expect(sims![0]!.status).toBe('complete');
  });
  it('uses the worker and resolves with its response', async () => {
    const w = new FakeWorker();
    const c = new SimulationClient(() => w);
    const p = c.run(payload([70]));
    expect(w.posted).toHaveLength(1);
    w.reply(w.posted[0]!.version, [70]);
    expect(await p).toHaveLength(1);
  });
  it('a newer request supersedes the older: stale results are ignored, old worker terminated', async () => {
    const workers: FakeWorker[] = [];
    const c = new SimulationClient(() => { const w = new FakeWorker(); workers.push(w); return w; });
    const p1 = c.run(payload([60]));
    const v1 = workers[0]!.posted[0]!.version;
    const p2 = c.run(payload([75]));
    expect(await p1).toBeNull();
    expect(workers[0]!.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    workers[0]!.reply(v1, [60]); // late answer from the dead worker
    const v2 = workers[1]!.posted[0]!.version;
    expect(v2).toBeGreaterThan(v1);
    workers[1]!.reply(v2, [75]);
    const r = await p2;
    expect(r).toHaveLength(1);
    expect(r![0]!.targetSpeedMps).toBeCloseTo(mphToMps(75), 6);
  });
  it('cancel resolves null and a late result is dropped', async () => {
    const w = new FakeWorker();
    const c = new SimulationClient(() => w);
    const p = c.run(payload([70]));
    const v = w.posted[0]!.version;
    c.cancel();
    expect(await p).toBeNull();
    w.reply(v, [70]);
    expect(w.terminated).toBe(true);
  });
  it('worker error falls back to the main thread', async () => {
    const w = new FakeWorker();
    const c = new SimulationClient(() => w);
    const p = c.run(payload([70]));
    w.onerror?.(new Error('boom'));
    expect(await p).toHaveLength(1);
  });
  it('main-thread fallback superseded before it runs resolves null', async () => {
    const c = new SimulationClient(null);
    const p1 = c.run(payload([60]));
    const p2 = c.run(payload([70]));
    expect(await p1).toBeNull();
    expect((await p2)![0]!.targetSpeedMps).toBeCloseTo(mphToMps(70), 6);
  });
  it('handler reports errors as a response instead of throwing', () => {
    const r = handleScenarioRequest({ kind: 'scenarios', version: 3, ...payload([70]), terrain: null as never });
    expect(r.ok).toBe(false);
    expect(r.version).toBe(3);
  });
});

describe('performance: 2,000-mile synthetic route, 5 scenarios', () => {
  it('runs in a few seconds in Node', () => {
    const len = 2_000 * M_PER_MILE;
    const terrain = terrainOf(len, (x) => 300 + 250 * Math.sin(x / 30_000) + 80 * Math.sin(x / 7_000));
    const t0 = performance.now();
    const r = handleScenarioRequest({
      kind: 'scenarios', version: 1, terrain, profile, drivetrain: dt, base: {}, speedsMph: [55, 60, 65, 70, 75],
    });
    const ms = performance.now() - t0;
    if (!r.ok) throw new Error(r.error);
    for (const s of r.sims) expect(s.status).toBe('complete');
    expect(ms).toBeLessThan(30_000);
  }, 60_000);
});
