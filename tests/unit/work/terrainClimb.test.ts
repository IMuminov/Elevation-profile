import { describe, expect, it } from 'vitest';
import { climbOf } from '../../../src/work/terrainOf';

// Made-up terrain: a steady ramp with the roughness a DEM has along a road (cuts, bridges, noise).
const ramp = (n: number, riseM: number, noiseM: number, day = 0, from = 0): { e: number; stepM: number; day: number }[] =>
  Array.from({ length: n }, (_, i) => ({ e: from + (riseM * i) / (n - 1) + (i % 2 ? noiseM : -noiseM), stepM: 25, day }));

describe('climbOf (the recorded climb, counted as the planned route counts its own)', () => {
  it('counts the road, not the roughness between 25 m samples', () => {
    const pts = ramp(4000, 500, 2); // 100 km up 500 m, ±2 m of noise: every rise summed would be about 8,500 m
    const { climbM, descentM } = climbOf(pts, 100_000);
    expect(climbM).toBeGreaterThan(480);
    expect(climbM).toBeLessThan(520);
    expect(descentM).toBeLessThan(10);
  });
  it('counts no climb across the night between two days', () => {
    const pts = [...ramp(400, 0, 0, 0, 100), ...ramp(400, 0, 0, 1, 900)];
    expect(climbOf(pts, 20_000)).toEqual({ climbM: 0, descentM: 0 });
  });
  it('skips samples with no trusted elevation and needs two to count anything', () => {
    expect(climbOf([{ e: NaN, stepM: 25, day: 0 }, { e: 50, stepM: 25, day: 0 }], 50)).toEqual({ climbM: 0, descentM: 0 });
    const pts = ramp(400, 100, 0);
    for (let i = 100; i < 200; i++) pts[i] = { e: NaN, stepM: 25, day: 0 }; // a quarter of the ramp not trusted: its rise is not counted
    const { climbM } = climbOf(pts, 10_000);
    expect(climbM).toBeGreaterThan(65);
    expect(climbM).toBeLessThan(80);
  });
});
