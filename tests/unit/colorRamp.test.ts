import { describe, expect, it } from 'vitest';
import { COLOR_RAMP, colorReliefExpression, rampToCssGradient } from '../../src/map/colorRamp';

describe('colorRamp', () => {
  it('has strictly increasing stops', () => {
    for (let i = 1; i < COLOR_RAMP.length; i++) {
      expect(COLOR_RAMP[i]![0]).toBeGreaterThan(COLOR_RAMP[i - 1]![0]);
    }
  });
  it('builds an interpolate expression over elevation', () => {
    const e = colorReliefExpression() as unknown[];
    expect(e.slice(0, 3)).toEqual(['interpolate', ['linear'], ['elevation']]);
    expect(e.length).toBe(3 + COLOR_RAMP.length * 2);
    expect(e[3]).toBe(-100);
    expect(e[4]).toBe('#1f4e79');
  });
  it('builds a css gradient containing every color', () => {
    const g = rampToCssGradient();
    expect(g.startsWith('linear-gradient(to top,')).toBe(true);
    for (const [, c] of COLOR_RAMP) expect(g).toContain(c);
    expect(g).toContain('0.00%');
    expect(g).toContain('100.00%');
  });
});
