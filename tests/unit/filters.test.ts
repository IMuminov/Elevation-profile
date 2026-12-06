import { describe, expect, it } from 'vitest';
import { despike, fillNaN, median3, movingAverage, smoothingPreset } from '../../src/profile/filters';

const f32 = (a: number[]) => Float32Array.from(a);

describe('fillNaN', () => {
  it('interpolates interior gaps and extends edges', () => {
    const out = fillNaN(f32([NaN, 10, NaN, NaN, 40, NaN]));
    expect([...out]).toEqual([10, 10, 20, 30, 40, 40]);
  });
  it('throws when all NaN', () => {
    expect(() => fillNaN(f32([NaN, NaN]))).toThrow();
  });
});

describe('median3 / movingAverage', () => {
  it('median removes single-point spikes', () => {
    expect([...median3(f32([1, 1, 50, 1, 1]))]).toEqual([1, 1, 1, 1, 1]);
  });
  it('moving average preserves a linear ramp (including edges)', () => {
    const ramp = f32(Array.from({ length: 50 }, (_, i) => i * 2));
    const out = movingAverage(ramp, 7);
    for (let i = 0; i < ramp.length; i++) expect(out[i]).toBeCloseTo(ramp[i]!, 3);
  });
  it('smooths noise', () => {
    const out = movingAverage(f32([0, 10, 0, 10, 0, 10, 0]), 3);
    expect(out[3]).toBeCloseTo(10 / 3, 4);
    expect(out[2]).toBeCloseTo(20 / 3, 4);
  });
});

describe('despike', () => {
  it('removes a bridge dip', () => {
    const e = f32([...Array(10).fill(100), 70, 70, 70, ...Array(10).fill(100)]);
    const { e: out, fixed } = despike(e, 50, 12, 500);
    expect(fixed).toBe(1);
    for (const v of out) expect(v).toBeCloseTo(100, 4);
  });
  it('removes a spike up', () => {
    const e = f32([...Array(5).fill(100), 130, 130, ...Array(5).fill(100)]);
    const { e: out, fixed } = despike(e, 50, 12, 500);
    expect(fixed).toBe(1);
    expect(Math.max(...out)).toBeCloseTo(100, 4);
  });
  it('leaves a real 6% 2 km climb untouched', () => {
    const e = f32(Array.from({ length: 41 }, (_, i) => 100 + i * 3));
    const { e: out, fixed } = despike(e, 50, 12, 500);
    expect(fixed).toBe(0);
    expect([...out]).toEqual([...e]);
  });
  it('leaves a permanent cliff step untouched', () => {
    const e = f32([...Array(10).fill(100), ...Array(10).fill(60)]);
    expect(despike(e, 50, 12, 500).fixed).toBe(0);
  });
  it('smoothing presets', () => {
    expect(smoothingPreset('low')).toBe(100);
    expect(smoothingPreset()).toBe(200);
    expect(smoothingPreset('high')).toBe(400);
  });
});
