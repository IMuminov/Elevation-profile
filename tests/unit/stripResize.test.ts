import { describe, expect, it } from 'vitest';
import { STRIP_SCALE_DEFAULT, STRIP_SCALE_MAX, STRIP_SCALE_MIN } from '../../src/config';
import { clampStripScale, scaleFromDrag } from '../../src/ui/stripResize';

describe('strip resize', () => {
  it('clamps and defaults', () => {
    expect(clampStripScale(NaN)).toBe(STRIP_SCALE_DEFAULT);
    expect(clampStripScale(0)).toBe(STRIP_SCALE_MIN);
    expect(clampStripScale(9)).toBe(STRIP_SCALE_MAX);
  });
  it('dragging up grows, down shrinks', () => {
    expect(scaleFromDrag(1, 100, 500, 450)).toBeCloseTo(1.5);
    expect(scaleFromDrag(1, 100, 500, 540)).toBeCloseTo(0.8);
    expect(scaleFromDrag(1, 0, 500, 450)).toBe(1);
  });
});
