import { describe, expect, it } from 'vitest';
import { airDensity, blendUv, fromUv, headCross, heightFactor, standardPressureHpa, toUv } from '../../../src/weather/vector';

describe('wind vectors', () => {
  it('a wind from the north blows south, from the west blows east', () => {
    const n = toUv(10, 0), w = toUv(10, 270);
    expect(n.u).toBeCloseTo(0); expect(n.v).toBeCloseTo(-10);
    expect(w.u).toBeCloseTo(10); expect(w.v).toBeCloseTo(0);
  });
  it('round-trips speed and direction', () => {
    for (const d of [0, 45, 90, 181, 270, 359]) {
      const { u, v } = toUv(7, d);
      const r = fromUv(u, v);
      expect(r.speedMps).toBeCloseTo(7); expect(r.dirDeg).toBeCloseTo(d);
    }
    expect(fromUv(0, 0)).toEqual({ speedMps: 0, dirDeg: 0 });
  });
  it('averages as vectors: 350° and 10° blend to north, not 180°', () => {
    const a = toUv(10, 350), b = toUv(10, 10);
    const m = blendUv([{ ...a, w: 1 }, { ...b, w: 1 }]);
    const r = fromUv(m.u, m.v);
    expect(r.dirDeg < 1 || r.dirDeg > 359).toBe(true);
    expect(r.speedMps).toBeCloseTo(9.848, 2);
    expect(blendUv([])).toEqual({ u: 0, v: 0 });
  });
});

describe('head and cross wind', () => {
  it('heading into the wind is a full headwind; with it, a full tailwind', () => {
    expect(headCross(10, 90, 90).headMps).toBeCloseTo(10);
    expect(headCross(10, 270, 90).headMps).toBeCloseTo(-10);
    expect(headCross(10, 90, 90).crossMps).toBeCloseTo(0);
  });
  it('wind from the right of the truck is a positive crosswind', () => {
    // driving north, wind from the east
    const r = headCross(10, 90, 0);
    expect(r.headMps).toBeCloseTo(0); expect(r.crossMps).toBeCloseTo(10);
    expect(headCross(10, 270, 0).crossMps).toBeCloseTo(-10);
  });
});

describe('height and density', () => {
  it('scales 10 m wind to 3 m with the log profile (≈ 0.74)', () => {
    expect(heightFactor(0.1, 3, 10)).toBeCloseTo(0.7386, 3);
  });
  it('air density: standard sea level is 1.225, thinner and warmer is less', () => {
    expect(airDensity(1013.25, 15)).toBeCloseTo(1.225, 3);
    expect(airDensity(900, 30)).toBeLessThan(airDensity(1013.25, 15));
  });
  it('standard pressure falls with height', () => {
    expect(standardPressureHpa(0)).toBeCloseTo(1013.25);
    expect(standardPressureHpa(1100)).toBeCloseTo(887, -1);
  });
});
