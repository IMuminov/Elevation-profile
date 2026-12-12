import { describe, expect, it } from 'vitest';
import { bandLayout, linearScale, niceStep, niceTicks } from '../../../src/chart/scale';

describe('linearScale', () => {
  it('maps the domain onto the range, inverted ranges included', () => {
    const y = linearScale([0, 100], [120, 0]);
    expect(y(0)).toBe(120);
    expect(y(100)).toBe(0);
    expect(y(25)).toBe(90);
    expect(linearScale([-50, 50], [0, 200])(0)).toBe(100);
  });
  it('a zero-width domain maps to the middle', () => expect(linearScale([5, 5], [0, 10])(5)).toBe(5));
});

describe('niceStep / niceTicks', () => {
  it('steps are 1, 2 or 5 × 10^k', () => {
    expect(niceStep(1000, 4)).toBe(200);
    expect(niceStep(1700, 4)).toBe(500);
    expect(niceStep(0.9, 4)).toBeCloseTo(0.2, 12);
    expect(niceStep(0, 4)).toBe(1);
  });
  it('ticks cover the range with round numbers', () => {
    expect(niceTicks(0, 1597)).toEqual([0, 500, 1000, 1500, 2000]);
    expect(niceTicks(0.1, 0.9)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });
  it('a range across zero holds 0; a flat range still gets two ticks', () => {
    expect(niceTicks(-300, 900)).toContain(0);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
    expect(niceTicks(1597, 1597)).toEqual([0, 2000]);
    expect(niceTicks(-40, -40)).toEqual([-50, 0]);
    expect(niceTicks(10, -10)[0]).toBeLessThanOrEqual(-10);
    expect(niceTicks(Number.NaN, 1)).toEqual([]);
  });
});

describe('bandLayout', () => {
  it('equal slots; marks at most maxBand wide with a gap between them', () => {
    const b = bandLayout(8, 400, { gap: 2, maxBand: 24 });
    expect(b.slot).toBe(50);
    expect(b.band).toBe(24);
    expect(b.x).toEqual([0, 50, 100, 150, 200, 250, 300, 350]);
    expect(bandLayout(10, 100, { gap: 2, maxBand: 24 }).band).toBe(8);
  });
  it('nothing to lay out', () => expect(bandLayout(0, 100, { gap: 2, maxBand: 24 })).toEqual({ x: [], slot: 0, band: 0 }));
});
