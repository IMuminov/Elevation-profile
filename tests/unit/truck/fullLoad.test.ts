import { describe, expect, it } from 'vitest';
import { efficiencyAt, fullLoadFactor } from '../../../src/truck/physics/fuelModel';
import { defaultProfile } from '../../../src/truck/physics/profile';

describe('engine efficiency near full power (model audit M8)', () => {
  const p = defaultProfile();
  it('leaves cruise loads alone and penalises the top 20 % of power', () => {
    expect(fullLoadFactor(p, 140_000)).toBe(1);
    expect(fullLoadFactor(p, 0.8 * p.ratedPowerW)).toBe(1);
    expect(fullLoadFactor(p, p.ratedPowerW)).toBeCloseTo(1.06, 9);
    expect(efficiencyAt(p, 140_000)!).toBeCloseTo(0.42, 3);
  });
  it('makes efficiency peak below rated power', () => {
    const peak = efficiencyAt(p, 0.8 * p.ratedPowerW)!;
    expect(efficiencyAt(p, p.ratedPowerW)!).toBeLessThan(peak);
    expect(efficiencyAt(p, p.ratedPowerW)!).toBeGreaterThan(0.4);
  });
});
