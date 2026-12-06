import { beforeAll, describe, expect, it } from 'vitest';
import { computeLookahead } from '../../src/live/lookahead';
import type { Profile } from '../../src/types';
import { EAST, makeProfile } from './liveHelpers';

// flat 5 km, +6 % for 2 km, flat 3 km, −7 % for 1.5 km (11.5 km total)
const elev = (d: number) => {
  if (d <= 5000) return 100;
  if (d <= 7000) return 100 + 0.06 * (d - 5000);
  if (d <= 10000) return 220;
  return 220 - 0.07 * (d - 10000);
};

describe('computeLookahead', () => {
  let p: Profile;
  beforeAll(async () => {
    p = await makeProfile(
      [
        [-100, 40],
        [-100 + EAST(11500), 40],
      ],
      elev,
    );
  });

  it('finds the next steep grade from the start', () => {
    const la = computeLookahead(p, 0, 16093);
    expect(la.insideSteep).toBeNull();
    expect(la.nextSteep).not.toBeNull();
    expect(la.nextSteep!.avgGrade).toBeGreaterThan(4);
    expect(la.distanceToNextSteep!).toBeGreaterThan(4800);
    expect(la.distanceToNextSteep!).toBeLessThan(5300);
    expect(la.currentElevation).toBeCloseTo(100, 0);
    expect(la.netChange).toBeCloseTo(elev(11500) - 100, -1);
    expect(la.highest.e).toBeGreaterThan(215);
    expect(la.highest.d).toBeGreaterThan(6900);
    expect(la.totalClimb).toBeGreaterThan(110);
    expect(la.nextClimb).not.toBeNull();
    expect(la.nextDescent).not.toBeNull();
  });

  it('reports being inside a steep section with its remaining length', () => {
    const la = computeLookahead(p, 5500, 16093);
    expect(la.insideSteep).not.toBeNull();
    expect(la.distanceToNextSteep).toBe(0);
    const remaining = la.insideSteep!.endD - 5500;
    expect(remaining).toBeGreaterThan(1250);
    expect(remaining).toBeLessThan(1750);
    expect(la.currentGrade).toBeGreaterThan(4);
  });

  it('looks past the climb to the descent and respects a short window', () => {
    const la = computeLookahead(p, 8000, 2000);
    expect(la.windowEnd).toBe(10000);
    expect(la.nextSteep!.avgGrade).toBeLessThan(-4);
    expect(la.distanceToNextSteep!).toBeGreaterThan(1800);
    expect(Math.abs(la.netChange)).toBeLessThan(5);
  });

  it('handles the end of the route', () => {
    const la = computeLookahead(p, 99999, 16093);
    expect(la.windowEnd).toBe(p.stats.totalDistance);
    expect(la.nextClimb).toBeNull();
    expect(la.nextDescent).toBeNull();
  });
});
