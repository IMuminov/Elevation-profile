import { describe, expect, it } from 'vitest';
import { discountedCostCents, FUEL_UPS, retailCostCents, savingsCents, sortFuelUps, totalFuelUps } from '../../../src/fuel/fuelUps';

describe('fuel-ups', () => {
  it('holds the two receipts', () => {
    expect(FUEL_UPS.map((f) => [f.id, f.date, f.gallons, f.retailPerGal, f.discountedPerGal])).toEqual([
      ['6851639', '2026-12-04', 139.478, 5.079, 4.2],
      ['1448858', '2026-12-09', 127.081, 5.039, 3.92],
    ]);
  });
  it('prices a fill at retail and discounted', () => {
    const f = FUEL_UPS[0]!;
    expect(retailCostCents(f)).toBe(70841);
    expect(discountedCostCents(f)).toBe(58581);
    expect(savingsCents(f)).toBe(12260);
  });
  it('totals fills', () => {
    const t = totalFuelUps(FUEL_UPS);
    expect(t.fills).toBe(2);
    expect(t.gallons).toBeCloseTo(266.559, 3);
    expect(t.savingsCents).toBe(t.retailCents - t.discountedCents);
  });
  it('sorts newest first without mutating', () => {
    expect(sortFuelUps(FUEL_UPS).map((f) => f.date)).toEqual(['2026-12-09', '2026-12-04']);
    expect(FUEL_UPS[0]!.date).toBe('2026-12-04');
  });
});
