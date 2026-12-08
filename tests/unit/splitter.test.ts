import { describe, expect, it } from 'vitest';
import { SPLIT_DEFAULT, SPLIT_MAX, SPLIT_MIN } from '../../src/config';
import { clampSplit, splitFromPointer } from '../../src/ui/splitter';

describe('splitter', () => {
  it('clamps to the allowed range', () => {
    expect(clampSplit(0.01)).toBe(SPLIT_MIN);
    expect(clampSplit(0.99)).toBe(SPLIT_MAX);
    expect(clampSplit(0.4)).toBe(0.4);
    expect(clampSplit(Number.NaN)).toBe(SPLIT_DEFAULT);
  });
  it('maps the pointer to the chart share (right of the divider)', () => {
    expect(splitFromPointer(500, 400, 1400)).toBe(SPLIT_MAX);
    expect(splitFromPointer(900, 400, 1400)).toBeCloseTo(0.5);
    expect(splitFromPointer(1100, 400, 1400)).toBeCloseTo(0.3);
    expect(splitFromPointer(10, 400, 400)).toBe(SPLIT_DEFAULT);
  });
});
