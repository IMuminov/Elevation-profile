import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { availablePowerW } from '../../../src/truck/physics/engineModel';
import { evaluateFuel } from '../../../src/truck/physics/fuelModel';
import { calibrateMeasuredFlat } from '../../../src/truck/physics/calibration';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { chooseGear, defaultDrivetrain, tractiveForce } from '../../../src/truck/physics/transmissionModel';
import { lbToKg, mphToMps, M_PER_MILE } from '../../../src/truck/physics/units';
import { sustainableSpeed } from '../../../src/truck/physics/vehicleDynamics';
import { initialLiveState, updateLive } from '../../../src/truck/live/livePrediction';
import {
  SimulationCache, compareScenarios, computeScenarios, evaluateScenarios, flatEquivalent, hashOf, terrainImpact,
} from '../../../src/truck/simulation';
import { buildTruckTerrain } from '../../../src/truck/terrain';
import { handleScenarioRequest } from '../../../src/truck/worker/handler';
import { fmtHm } from '../../../src/truck/ui/format';

/**
 * Real calculated examples from the implemented engine (all inputs SYNTHETIC: no real route or measured data).
 * `TRUCK_REPORT=1 npx vitest run tests/unit/truck/examples.test.ts` regenerates docs/truck/generated/EXAMPLES.md.
 * Without the variable the test only checks invariants.
 */
const dt = defaultDrivetrain();
const mass = lbToKg(55_000);
const hist = { ...defaultProfile(), massKg: mass }; // what the app uses by default (historical MPG: evidence only)
const cal = calibrateMeasuredFlat(hist, { speedMph: 70, mpg: 8, massKg: mass });
if (!cal.ok) throw new Error(cal.reason);
const flatRef = cal.profile; // opt-in "measured flat" mode: 8 MPG at 70 mph on level road
const SPEEDS = [55, 60, 65, 70, 75];
const GRADES = [-2, -1, 0, 1, 2, 4, 6];

function steadyCell(p: typeof hist, mph: number, gradePct: number): string {
  const v = mphToMps(mph);
  const g = gradePct / 100;
  const sus = sustainableSpeed(dt, p, g, { massKg: mass });
  if (sus.speedMps < v - 0.05) return `power-limited (max ${(sus.speedMps / 0.44704).toFixed(0)} mph)`;
  const probe = evaluateFuel(p, { speedMps: v, gradeFraction: g, accelMps2: 0, massKg: mass });
  const gear = chooseGear(dt, p, { speedMps: v, requiredForceN: Math.max(0, probe.forces?.total ?? 0), currentGear: 12, dwellS: 1e6 }).gear;
  const t = tractiveForce(dt, p, gear, v);
  const r = evaluateFuel(p, {
    speedMps: v, gradeFraction: g, accelMps2: 0, massKg: mass, rpm: t.rpm, maxEnginePowerW: availablePowerW(t.rpm, p.ratedPowerW),
  });
  if (r.mpg === null || r.state === 'coasting' || r.state === 'brakingRequired' || r.state === 'possibleCutoff') {
    return `${r.state}${r.fuelGalPerH !== null ? ` (${r.fuelGalPerH.toFixed(1)} gal/h)` : ''}`;
  }
  return `${r.mpg.toFixed(1)} mpg (g${gear.gear}, ${t.rpm.toFixed(0)} rpm)`;
}

function table(p: typeof hist): string {
  const head = `| mph \\ grade | ${GRADES.map((g) => `${g > 0 ? '+' : ''}${g} %`).join(' | ')} |\n|---|${GRADES.map(() => '---').join('|')}|`;
  const rows = SPEEDS.map((mph) => `| ${mph} | ${GRADES.map((g) => steadyCell(p, mph, g)).join(' | ')} |`);
  return [head, ...rows].join('\n');
}

const synth = (lengthM: number, f: (x: number) => number, stepM = 100) => {
  const d: number[] = [];
  const e: number[] = [];
  for (let x = 0; x <= lengthM + 1e-9; x += 100) { d.push(x); e.push(f(x)); }
  return buildTruckTerrain({ d, e, lengthM }, { stepM });
};

describe('real calculated examples (synthetic inputs)', () => {
  it('steady-state grade table has no impossible MPG', () => {
    for (const p of [hist, flatRef]) for (const mph of SPEEDS) for (const g of GRADES) {
      const cell = steadyCell(p, mph, g);
      expect(cell).not.toMatch(/NaN|Infinity|-\d/);
    }
    expect(steadyCell(flatRef, 70, 0)).toMatch(/^8\.0 mpg/);
    expect(steadyCell(flatRef, 75, 6)).toMatch(/power-limited/);
  });

  it('route example, speed comparison, performance and (optionally) writes EXAMPLES.md', async () => {
    // ---- representative route: 120 mi synthetic rolling terrain (amplitude 150 m, plus 40 m short hills)
    const lenM = 120 * M_PER_MILE;
    const route = synth(lenM, (x) => 300 + 150 * Math.sin(x / 15_000) + 40 * Math.sin(x / 3_000));
    const keyBase = { routeId: 'synthetic-120mi', elevationVersion: 'v1', profileHash: hashOf(flatRef), settings: '' };
    const cache = new SimulationCache();
    const run = async (mph: number[]) => {
      const r = handleScenarioRequest({ kind: 'scenarios', version: 1, terrain: route, profile: flatRef, drivetrain: dt, base: {}, speedsMph: mph });
      return r.ok ? r.sims : null;
    };
    const sc = (await computeScenarios({ keyBase, speedsMph: SPEEDS, cache, run }))!;
    const ev = evaluateScenarios(sc, { dieselPricePerGal: 4 });
    const flat = flatEquivalent(route, flatRef, dt, { targetSpeedMps: mphToMps(70) });
    const impact = terrainImpact(sc.find((s) => s.speedMph === 70)!.sim, flat)!;
    for (const s of sc) { expect(s.complete).toBe(true); expect(Number.isFinite(s.fuelGal)).toBe(true); }
    expect(impact.fuelGal).toBeGreaterThan(0); // climbs cost more than descents save

    // ---- performance: 2,500 mi x 5 scenarios, live update, memory bound
    const bigLen = 2_500 * M_PER_MILE;
    const big = synth(bigLen, (x) => 300 + 250 * Math.sin(x / 30_000) + 80 * Math.sin(x / 7_000));
    const heap0 = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    const br = handleScenarioRequest({ kind: 'scenarios', version: 1, terrain: big, profile: flatRef, drivetrain: dt, base: {}, speedsMph: SPEEDS });
    const bigMs = performance.now() - t0;
    if (!br.ok) throw new Error(br.error);
    const heapMb = (process.memoryUsage().heapUsed - heap0) / 1e6;
    const t1 = performance.now();
    let st = initialLiveState();
    const N = 20_000;
    for (let i = 0; i < N; i++) {
      st = updateLive(st, { timestampMs: i * 1000, nowMs: i * 1000, speedMps: 31 + Math.sin(i / 50), distanceAlongM: i * 31, gradeFraction: 0.02 * Math.sin(i / 200) }, flatRef).state;
    }
    const liveMs = (performance.now() - t1) / N;
    const bigCache = new SimulationCache(24);
    for (let i = 0; i < 100; i++) bigCache.set(`k${i}`, br.sims[0]!);
    expect(bigCache.size).toBe(24);
    expect(liveMs).toBeLessThan(10);

    if (process.env.TRUCK_REPORT !== '1') return;
    const ref = sc.find((s) => s.speedMph === 70)!;
    const lines: string[] = [];
    lines.push('# Truck Optimization: calculated examples', '',
      'Generated by `TRUCK_REPORT=1 npx vitest run tests/unit/truck/examples.test.ts`. **All inputs are synthetic** (formula-built grades and terrain), not a real route or a measured truck. Nothing here is validated against real-world fuel data.', '',
      '## 1. Steady-speed fuel economy by speed and grade (55,000 lb)', '',
      'Each cell is the model\'s steady-state result with the gear the chooser would pick. Where the engine cannot hold the speed the cell says so and gives the highest sustainable speed instead of an MPG. Downhill cells that need no engine power are shown as a state, not an MPG.', '',
      '### 1a. Measured-flat mode (calibrated to 8 MPG at 70 mph on level road)', '', table(flatRef), '',
      '### 1b. Default mode (historical 8 MPG kept as evidence only; physics priors)', '', table(hist), '',
      '## 2. Representative route simulation (synthetic 120 mi rolling terrain, measured-flat profile)', '',
      `Distance ${(ref.sim.totals.distanceM / M_PER_MILE).toFixed(0)} mi, ascent/descent from the synthetic elevation function. Normal speed 70 mph:`, '',
      `- Trip fuel ${ref.fuelGal.toFixed(1)} gal, ${ref.mpg?.toFixed(2)} mpg, moving time ${fmtHm(ref.timeS)}, achieved average ${ref.achievedAvgMph.toFixed(1)} mph`,
      `- Elevation at start ${route.elevation[0]?.toFixed(0)} m, at end ${route.elevation[route.elevation.length - 1]?.toFixed(0)} m`,
      `- Flat-road counterfactual fuel ${flat.totals.fuelGal.toFixed(1)} gal -> terrain impact ${impact.fuelGal >= 0 ? '+' : ''}${impact.fuelGal.toFixed(2)} gal (${((impact.fuelFraction ?? 0) * 100).toFixed(1)} %): climbs cost more than descents give back because no energy is regenerated`,
      `- Power-limited stretches: ${ref.sim.powerLimitedSpans.length}; braking stretches: ${ref.sim.brakingSpans.length}`, '',
      '## 3. Speed comparison on that route (diesel price $4.00/gal is an illustrative input, not a real price)', '',
      '| target | trip MPG | gallons | moving time | achieved avg | vs 70 mph |', '|---|---|---|---|---|---|',
      ...ev.comparisons.map(({ scenario: s, comparison: c }) =>
        `| ${s.speedMph} mph | ${s.mpg?.toFixed(2)} | ${s.fuelGal.toFixed(1)} | ${fmtHm(s.timeS)} | ${s.achievedAvgMph.toFixed(1)} mph | ${c && s.speedMph !== 70 ? c.sentence.replace(/^At \d+ mph you could /, '') : 'reference'} |`),
      '',
      `Best by fuel: ${ev.best.fuel?.speedMph} mph; best by time: ${ev.best.time?.speedMph} mph. Every scenario is hypothetical (no speed-limit data). ${compareScenarios(ref, sc[0]!, { dieselPricePerGal: 4 })?.savingsPerExtraHour !== null ? `Savings per extra hour at 55 mph: $${compareScenarios(ref, sc[0]!, { dieselPricePerGal: 4 })!.savingsPerExtraHour!.toFixed(2)}.` : ''}`, '',
      '## 4. Performance (this container, single thread, Node)', '',
      `- Hardware: ${os.cpus().length} x ${os.cpus()[0]?.model.trim()}, ${(os.totalmem() / 1e9).toFixed(1)} GB RAM, Node ${process.version}. **No iPad or phone testing happened.**`,
      `- 2,500 mi synthetic route (${big.distance.length.toLocaleString('en-US')} nodes at 100 m) x 5 scenarios: ${Math.round(bigMs)} ms total (${Math.round(bigMs / 5)} ms per scenario)`,
      `- Live update (\`updateLive\`, ${N.toLocaleString('en-US')} calls): ${(liveMs * 1000).toFixed(1)} us per update (target < 10 ms)`,
      `- Heap growth while holding the five 2,500 mi results: about ${heapMb.toFixed(0)} MB; the scenario cache is an LRU capped at 24 entries (tested: 100 inserts keep 24)`,
      '- In the browser the scenarios run in a Web Worker, so the main thread is not blocked; the browser timing was not benchmarked.', '');
    mkdirSync('docs/truck/generated', { recursive: true });
    writeFileSync('docs/truck/generated/EXAMPLES.md', lines.join('\n'));
  }, 120_000);
});
