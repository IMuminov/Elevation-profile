import { describe, expect, it } from 'vitest';
import { accuracyPx } from '../../../src/map/travel';

describe('accuracyPx', () => {
  it('doubles per zoom level and grows with latitude', () => {
    expect(accuracyPx(78271.517, 0, 0)).toBeCloseTo(1);
    expect(accuracyPx(5, 41, 16)).toBeCloseTo(5.5, 0); // a good fix: inside the truck's dot
    expect(accuracyPx(50, 41, 17)).toBeCloseTo(2 * accuracyPx(50, 41, 16));
  });
});
