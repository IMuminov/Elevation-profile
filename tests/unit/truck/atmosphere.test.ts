import { describe, expect, it } from 'vitest';
import { airDensityAt, monthSeaLevelTempC, SEA_LEVEL_DENSITY } from '../../../src/truck/physics/atmosphere';
import { segmentDensities } from '../../../src/truck/simulation/routeSimulator';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { buildTruckTerrain } from '../../../src/truck/terrain';

describe('air density along a planned route (model audit M2)', () => {
  it('is the standard 1.225 at sea level and 15 °C, thinner up high, denser in the cold', () => {
    expect(SEA_LEVEL_DENSITY).toBeCloseTo(1.225, 3);
    expect(airDensityAt(2_100, 4)).toBeCloseTo(1.038, 2); // Laramie summit in December
    expect(airDensityAt(0, -10)).toBeGreaterThan(1.33);
    expect(airDensityAt(NaN)).toBeCloseTo(1.225, 3);
  });
  it('takes the month\'s normal', () => {
    expect(monthSeaLevelTempC(new Date(2026, 0, 15))).toBe(3);
    expect(monthSeaLevelTempC(new Date(2026, 6, 15))).toBe(27);
  });
  it('per segment follows the elevation and keeps the profile\'s own prior at sea level', () => {
    const d: number[] = [], e: number[] = [];
    for (let x = 0; x <= 2_000; x += 25) { d.push(x); e.push(x); } // 0 → 2,000 m
    const t = buildTruckTerrain({ d, e, lengthM: 2_000 });
    const p = defaultProfile();
    const rho = segmentDensities(t, p);
    expect(rho[0]).toBeCloseTo(1.225, 2);
    expect(rho[rho.length - 1]!).toBeLessThan(1.02);
    const scaled = segmentDensities(t, { ...p, airDensity: 1.1 });
    expect(scaled[0]).toBeCloseTo(1.1, 2);
  });
});
