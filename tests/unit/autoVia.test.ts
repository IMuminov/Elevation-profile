import { describe, expect, it } from 'vitest';
import type { LngLat } from '../../src/types';
import { haversine } from '../../src/util/geo';
import { pickViaPoints } from '../../src/routing/autoVia';

// a straight line along the equator, one vertex per 0.1° (~11 km)
const line: LngLat[] = Array.from({ length: 301 }, (_, i) => [i * 0.1, 0]);
const total = haversine(line[0]!, line.at(-1)!);

describe('pickViaPoints', () => {
  it('adds nothing when the trip fits in one leg', () => {
    expect(pickViaPoints(line, total + 1)).toEqual([]);
  });
  it('splits into legs no longer than the maximum', () => {
    const max = total / 2.5; // → 3 legs, 2 via points
    const via = pickViaPoints(line, max);
    expect(via).toHaveLength(2);
    const pts = [line[0]!, ...via, line.at(-1)!];
    for (let i = 1; i < pts.length; i++)
      expect(haversine(pts[i - 1]!, pts[i]!)).toBeLessThanOrEqual(max * 1.02);
    expect(via[0]![0]).toBeLessThan(via[1]![0]);
  });
  it('handles degenerate input', () => {
    expect(pickViaPoints([], 100)).toEqual([]);
    expect(pickViaPoints(line, 0)).toEqual([]);
  });
});
