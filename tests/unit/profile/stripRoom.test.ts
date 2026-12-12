import { describe, expect, it } from 'vitest';
import { compactRange, paddedRange } from '../../../src/chart/chartMath';
import { rangeWithStripRoom } from '../../../src/profile/gradeStrip';

/** Height (px) of the lowest data point above the plot's bottom edge. */
const lift = ([lo, hi]: [number, number], min: number, plotPx: number): number => ((min - lo) / (hi - lo)) * plotPx;

describe('rangeWithStripRoom (the grade strip never covers the line)', () => {
  const padded = (lo: number, hi: number): [number, number] => paddedRange(lo, hi, 30);
  const compact = (lo: number, hi: number): [number, number] => compactRange(lo, hi, 100);
  it('lowers the bottom until the lowest point is at least the strip height above it', () => {
    // 5 % padding of a 1000 m span in a 120 px plot is 6 px: under the 14 px strip
    expect(lift(padded(1000, 2000), 1000, 120)).toBeLessThan(14);
    const r = rangeWithStripRoom(padded, 1000, 2000, 14, 120);
    expect(lift(r, 1000, 120)).toBeGreaterThanOrEqual(14 - 1e-6);
    expect(r[1]).toBeGreaterThanOrEqual(2000);
  });
  it('keeps the chart rule (nice compact steps) when it can', () => {
    const r = rangeWithStripRoom(compact, 1000, 2000, 14, 80);
    expect(lift(r, 1000, 80)).toBeGreaterThanOrEqual(14 - 1e-6);
    // still a range the compact rule produces (whole steps)
    expect(compact(r[0], 2000)[0]).toBeLessThanOrEqual(r[0]);
    expect(Number.isInteger(r[0])).toBe(true);
  });
  it('leaves a range that already has room alone; nothing to do without a size', () => {
    const tall = padded(1000, 1010);
    expect(rangeWithStripRoom(padded, 1000, 1010, 14, 400)).toEqual(tall);
    expect(rangeWithStripRoom(padded, 1000, 2000, 14, 0)).toEqual(padded(1000, 2000));
  });
  it('a flat profile is lifted too', () => {
    const r = rangeWithStripRoom(padded, 500, 500, 14, 60);
    expect(lift(r, 500, 60)).toBeGreaterThanOrEqual(14 - 1e-6);
  });
});
