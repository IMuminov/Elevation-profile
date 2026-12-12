import { describe, expect, it } from 'vitest';
import { WET_CRR_FACTOR, SNOW_CRR_FACTOR } from '../../../src/truck/config';
import { crrTempFactor, roadCrrFactor } from '../../../src/truck/physics/rolling';

describe('rolling resistance and the weather (model audit M7)', () => {
  it('rises 0.5 % per °C below 15 °C, capped; 1 when unknown', () => {
    expect(crrTempFactor(20)).toBe(1);
    expect(crrTempFactor(-5)).toBeCloseTo(1.1, 9);
    expect(crrTempFactor(-80)).toBe(1.25);
    expect(crrTempFactor(null)).toBe(1);
  });
  it('wet above freezing takes the wet factor, wet at or below freezing the snow factor', () => {
    expect(roadCrrFactor(10, true)).toBeCloseTo(1.025 * WET_CRR_FACTOR, 9);
    expect(roadCrrFactor(-2, true)).toBeCloseTo(1.085 * SNOW_CRR_FACTOR, 9);
    expect(roadCrrFactor(-2, false)).toBeCloseTo(1.085, 9);
    expect(roadCrrFactor(null, true)).toBeCloseTo(WET_CRR_FACTOR, 9);
  });
});
