import { describe, expect, it } from 'vitest';
import { corridorHubs, distanceToRoute } from '../../src/routing/corridors';
import type { LngLat } from '../../src/types';

// made-up places on a plain grid (about 85 km a degree of longitude at 40° N, 111 km a degree of latitude)
const A: LngLat = [-110, 40];
const B: LngLat = [-90, 40];
const line = (from: LngLat, to: LngLat, n = 200): LngLat[] =>
  Array.from({ length: n + 1 }, (_, i) => [from[0] + ((to[0] - from[0]) * i) / n, from[1] + ((to[1] - from[1]) * i) / n]);
const RULES = { maxDetour: 1.25, minOffsetM: 120_000, offsetShare: 0.06, endShare: 0.15 };

describe('other ways to go: the hub an extra route goes through', () => {
  it('measures how far a place is from a route', () => {
    const r = line(A, B);
    expect(distanceToRoute([-100, 40], r)).toBeLessThan(1000);
    expect(distanceToRoute([-100, 42], r) / 1000).toBeCloseTo(222, -1);
    expect(distanceToRoute([-100, 42], [])).toBe(Infinity);
  });

  it('skips hubs on the route found, next to either end, or far out of the way; least detour first', () => {
    const hubs = [
      ['On the route', [-100, 40.3]],
      ['North, near', [-100, 42.5]],
      ['South, nearer', [-100, 38.5]],
      ['Too far north', [-100, 48]],
      ['Next to the start', [-108.5, 41.6]],
      ['Behind the end', [-85, 40]],
    ] as const;
    const got = corridorHubs(A, B, [line(A, B)], hubs, RULES).map((h) => h.name);
    expect(got).toEqual(['South, nearer', 'North, near']);
  });

  it('a hub near a route already added is not offered again', () => {
    const hubs = [['North', [-100, 42.5]], ['South', [-100, 38]]] as const;
    const viaSouth = [...line(A, [-100, 38]), ...line([-100, 38], B)];
    expect(corridorHubs(A, B, [line(A, B), viaSouth], hubs, RULES).map((h) => h.name)).toEqual(['North']);
  });

  it('the distance a hub must keep grows with the trip', () => {
    // 6% of a 1,700 km trip is 102 km, under the 120 km floor; on a 3,400 km trip it is 204 km
    const hub = [['Off by 160 km', [-100, 41.45]]] as const;
    expect(corridorHubs(A, B, [line(A, B)], hub, RULES)).toHaveLength(1);
    const far: LngLat = [-70, 40];
    expect(corridorHubs([-110, 40], far, [line([-110, 40], far)], [['Off by 160 km', [-90, 41.45]]], RULES)).toHaveLength(0);
  });

  it('no trip, no hub', () => {
    expect(corridorHubs(A, A, [], [['X', [-100, 42]]], RULES)).toEqual([]);
  });
});
