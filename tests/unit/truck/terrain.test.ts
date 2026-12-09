import { describe, expect, it } from 'vitest';
import {
  buildTruckTerrain,
  dedupe,
  fractionFromPercent,
  gradeAngle,
  gradeFraction,
  gradePercent,
  horizontalDistances,
  inclinedDistance,
  repairSpikes,
} from '../../../src/truck/terrain';

/** Deterministic pseudo-noise in [-1, 1]. */
const noise = (i: number) => Math.sin(i * 12.9898) * 0.5 + Math.sin(i * 78.233) * 0.5;

function sample(len: number, spacing: number, f: (d: number) => number, jitter = 0): { d: number[]; e: number[] } {
  const d: number[] = [];
  const e: number[] = [];
  for (let i = 0; i * spacing <= len; i++) {
    d.push(i * spacing);
    e.push(f(i * spacing) + jitter * noise(i));
  }
  return { d, e };
}

const maxAbs = (a: Float64Array, from = 0, to = a.length) => {
  let m = 0;
  for (let i = from; i < to; i++) if (!Number.isNaN(a[i]!)) m = Math.max(m, Math.abs(a[i]!));
  return m;
};
const climb = (e: Float64Array) => {
  let c = 0;
  for (let i = 1; i < e.length; i++) c += Math.max(0, e[i]! - e[i - 1]!);
  return c;
};

describe('grade math', () => {
  it('fraction, percent, angle', () => {
    expect(gradeFraction(6, 100)).toBeCloseTo(0.06);
    expect(gradePercent(0.06)).toBeCloseTo(6);
    expect(fractionFromPercent(6)).toBeCloseTo(0.06);
    expect(gradeAngle(1)).toBeCloseTo(Math.PI / 4);
    expect(gradeAngle(-0.05)).toBeLessThan(0);
    expect(inclinedDistance(100, 0.06)).toBeCloseTo(100.1798, 3);
    expect(gradeFraction(5, 0)).toBeNaN();
    expect(gradeFraction(NaN, 10)).toBeNaN();
  });
  it('horizontal distance ignores repeated points', () => {
    const d = horizontalDistances([
      [0, 0],
      [0, 0],
      [0.001, 0],
    ]);
    expect(d[1]).toBe(0);
    expect(d[2]).toBeCloseTo(111.19, 1);
  });
});

describe('dedupe', () => {
  it('merges near-duplicates and drops invalid samples', () => {
    const r = dedupe({ d: [0, 0, 1, 100, 99, NaN, 200], e: [10, 10, 10, 20, 99, 5, NaN] });
    expect(r.d.length).toBe(2); // {0,0,1} and {100}; 200 has no elevation
    expect(r.duplicatesMerged).toBe(2);
    expect(r.invalidDropped).toBe(3); // backwards distance, NaN distance, NaN elevation
  });
});

describe('repairSpikes', () => {
  it('repairs a spike and flags (not clamps) an unreversed step', () => {
    const e = new Float64Array(40).fill(100);
    e[10] = 130;
    e[11] = 130;
    const r = repairSpikes(e, 25);
    expect(r.repairs).toBe(1);
    expect(r.e[10]).toBeCloseTo(100);
    const step = new Float64Array(40).fill(100).map((v, i) => (i >= 20 ? v + 60 : v));
    const s = repairSpikes(step, 25);
    expect(s.repairs).toBe(0);
    expect(s.discontinuities).toEqual([19]);
    expect(s.e[25]).toBe(160);
  });
});

describe('buildTruckTerrain', () => {
  it('removes an isolated spike and creates no sustained grade', () => {
    const raw = sample(6000, 25, () => 200);
    raw.e[100] = 260; // 60 m DEM spike (bridge/overpass artifact)
    const t = buildTruckTerrain(raw);
    expect(t.coverage.spikesRepaired).toBe(1);
    expect(maxAbs(t.sustainedGrade)).toBeLessThan(0.002);
    expect(maxAbs(t.fuelGrade)).toBeLessThan(0.002);
    expect(maxAbs(t.responsiveGrade)).toBeLessThan(0.002);
  });

  it('a wide multi-sample spike with soft edges does not become a sustained grade', () => {
    const raw = sample(6000, 25, () => 200);
    for (let i = 100; i < 104; i++) raw.e[i] = 240;
    const t = buildTruckTerrain(raw);
    expect(maxAbs(t.sustainedGrade)).toBeLessThan(0.005);
  });

  it('duplicate and very short-distance points do not create huge grades', () => {
    const d: number[] = [];
    const e: number[] = [];
    for (let i = 0; i <= 200; i++) {
      d.push(i * 25, i * 25, i * 25 + 0.5);
      e.push(100 + i * 0.5, 100 + i * 0.5 + 3 * noise(i), 100 + i * 0.5 - 2);
    }
    const t = buildTruckTerrain({ d, e });
    expect(t.coverage.duplicatesMerged).toBeGreaterThan(300);
    expect(maxAbs(t.responsiveGrade)).toBeLessThan(0.05); // truth is 2 %
    expect(t.fuelGrade[50]).toBeCloseTo(0.02, 2);
  });

  it('preserves a real 6 % 2 km climb within tolerance', () => {
    // flat 3 km, 2 km at 6 %, flat 3 km; 1 m noise; sampled every 30 m
    const f = (x: number) => (x < 3000 ? 0 : x < 5000 ? (x - 3000) * 0.06 : 120);
    const t = buildTruckTerrain(sample(8000, 30, f, 1));
    const mid = Math.round(4000 / t.stepM);
    expect(t.sustainedGrade[mid]).toBeGreaterThan(0.055);
    expect(t.sustainedGrade[mid]).toBeLessThan(0.065);
    expect(t.fuelGrade[mid]).toBeGreaterThan(0.05);
    expect(t.fuelGrade[mid]).toBeLessThan(0.07);
    expect(t.quality[mid]).toBe('reliable');
    // plateaus stay flat
    expect(Math.abs(t.sustainedGrade[Math.round(1500 / t.stepM)]!)).toBeLessThan(0.005);
  });

  it('preserves endpoint elevation difference (±0.5 m) and total climb (±10 %)', () => {
    const f = (x: number) => 30 * Math.sin((x / 3000) * Math.PI) + 0.01 * x; // rolling, net +80 m over 8 km
    const raw = sample(8000, 25, f, 1.5);
    const t = buildTruckTerrain(raw);
    const n = t.elevation.length;
    const rawDiff = raw.e.at(-1)! - raw.e[0]!;
    expect(t.elevation[n - 1]! - t.elevation[0]!).toBeCloseTo(rawDiff, 0);
    expect(Math.abs(t.elevation[n - 1]! - t.elevation[0]! - rawDiff)).toBeLessThan(0.5);
    const truth = Float64Array.from({ length: n }, (_, i) => f(i * 25));
    // filtered climb is close to the true climb, and removes noise-inflated climb in the raw series
    expect(Math.abs(climb(t.elevation) - climb(truth)) / climb(truth)).toBeLessThan(0.1);
    expect(climb(t.elevation)).toBeLessThan(climb(Float64Array.from(raw.e)));
  });

  it('flags missing spans unavailable and does not invent terrain', () => {
    const raw = sample(10_000, 25, (x) => x * 0.03);
    for (let i = 160; i < 260; i++) raw.e[i] = NaN; // 2.5 km missing
    const t = buildTruckTerrain(raw);
    const mid = Math.round(5000 / 25);
    expect(t.quality[mid]).toBe('unavailable');
    expect(t.elevation[mid]).toBeNaN();
    expect(t.fuelGrade[mid]).toBeNaN();
    expect(t.coverage.unavailableM).toBeGreaterThan(2000);
    expect(t.coverage.usableFraction).toBeLessThan(0.8);
    expect(t.quality[10]).toBe('reliable');
    // grades next to the gap never use samples from across it
    expect(t.sustainedGrade[170 - 1]).toBeNaN();
    expect(t.fuelGrade[20]).toBeCloseTo(0.03, 3);
  });

  it('flags trailing missing span and short gaps as estimated', () => {
    const raw = sample(5000, 25, () => 50);
    raw.e[100] = NaN;
    raw.e[101] = NaN;
    raw.e[102] = NaN;
    raw.e[103] = NaN;
    raw.e[104] = NaN;
    raw.e[105] = NaN;
    raw.e[106] = NaN; // 200 m gap bridged
    const t = buildTruckTerrain({ ...raw, lengthM: 6000 });
    expect(t.quality[Math.round(2650 / 25)]).toBe('estimated');
    expect(t.quality.at(-1)).toBe('unavailable');
    expect(t.distance.at(-1)).toBe(6000);
  });

  it('marks an unreversed discontinuity low confidence and does not smooth it into a steep grade', () => {
    const raw = sample(6000, 25, (x) => (x < 3000 ? 0 : 80));
    const t = buildTruckTerrain(raw);
    expect(t.coverage.discontinuities).toBe(1);
    expect(t.quality[Math.round(3000 / 25)]).toBe('low');
    expect(t.quality[10]).toBe('reliable');
  });

  it('widens windows for coarse sources', () => {
    const t = buildTruckTerrain(sample(20_000, 400, (x) => x * 0.02));
    expect(t.windowsM.fuelM).toBeGreaterThanOrEqual(1200);
    expect(t.fuelGrade[400]).toBeCloseTo(0.02, 3);
  });

  it('handles empty and tiny input without NaN crashes', () => {
    expect(buildTruckTerrain({ d: [], e: [] }).coverage.usableFraction).toBe(0);
    const one = buildTruckTerrain({ d: [0], e: [5] });
    expect(one.quality[0]).toBe('unavailable');
  });
});
