import { describe, expect, it } from 'vitest';
import { smoothedSpeeds } from '../../../src/trip/traceInput';
import type { Step } from '../../../src/trip/steps';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { defaultTraceParams, runAll, type TraceSegment } from '../../../src/truck/simulation/drivenTrace';
import { lbToKg, mphToMps } from '../../../src/truck/physics/units';

const step = (i: number, speedMps: number, dt = 1, moving = true, t0 = i * 1000): Step => ({
  t0, t1: t0 + dt * 1000, dt, distM: speedMps * dt, speedMps, moving, driveM: moving ? speedMps * dt : 0, lng: 0, lat: 0,
});
// mulberry32 + Box–Muller: repeatable noise
function noise(seed: number): () => number {
  let a = seed;
  const u = (): number => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return () => Math.sqrt(-2 * Math.log(Math.max(1e-12, u()))) * Math.cos(2 * Math.PI * u());
}
const segOf = (v: ArrayLike<number>): TraceSegment => {
  const n = v.length - 1;
  return {
    mode: 'cruise', dt: new Float64Array(n).fill(1), v0: Float64Array.from({ length: n }, (_, i) => v[i]!), v1: Float64Array.from({ length: n }, (_, i) => v[i + 1]!),
    grade: new Float64Array(n), moving: new Uint8Array(n).fill(1), headMps: 0, crossMps: 0, rho: 1.225, wet: false, massKg: lbToKg(55_000),
  };
};

describe('smoothedSpeeds (model audit M3)', () => {
  it('averages over ±5 s inside a run and leaves standing steps at 0', () => {
    const steps = [step(0, 10), step(1, 20), step(2, 10), step(3, 0, 1, false), step(4, 30)];
    const v = smoothedSpeeds(steps, 5);
    expect(v[1]).toBeCloseTo(40 / 3, 6);
    expect(v[3]).toBe(0);
    expect(v[4]).toBe(30); // a new run after the stop: not mixed with the speeds before it
  });
  it('does not average across a time gap', () => {
    const steps = [step(0, 10), step(1, 10), step(9, 30)];
    expect(smoothedSpeeds(steps, 5)[2]).toBe(30);
  });
  it('removes the phantom fuel of 0.3 m/s phone speed noise at one fix a second', () => {
    const v = mphToMps(68), n = 3600, g = noise(7);
    const steps = Array.from({ length: n + 1 }, (_, i) => step(i, v + 0.3 * g()));
    const raw = steps.map((s) => s.speedMps);
    const smooth = smoothedSpeeds(steps, 5);
    const p = defaultProfile(), params = defaultTraceParams(mphToMps(72));
    const clean = runAll(segOf(new Float64Array(n + 1).fill(v)), p, params)[0]!;
    const noisy = runAll(segOf(raw), p, params)[0]!;
    const fixed = runAll(segOf(smooth), p, params)[0]!;
    expect(noisy / clean - 1).toBeGreaterThan(0.05); // the problem
    expect(Math.abs(fixed / clean - 1)).toBeLessThan(0.01); // the fix
  });
});
