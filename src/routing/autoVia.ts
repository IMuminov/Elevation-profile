import type { LngLat } from '../types';
import { cumulativeDistances } from '../util/geo';

/**
 * Evenly spaced points along a road geometry so that no stretch between them exceeds `maxLegM`.
 * Returns [] when the trip already fits in one leg. Points are vertices of `coords`, so they lie on a road.
 */
export function pickViaPoints(coords: LngLat[], maxLegM: number): LngLat[] {
  if (coords.length < 2 || !(maxLegM > 0)) return [];
  const cum = cumulativeDistances(coords);
  const total = cum[cum.length - 1] ?? 0;
  const legs = Math.ceil(total / maxLegM);
  const out: LngLat[] = [];
  let j = 0;
  for (let k = 1; k < legs; k++) {
    const target = (total * k) / legs;
    while (j < coords.length - 1 && (cum[j + 1] ?? Infinity) < target) j++;
    const c = coords[j];
    if (c) out.push(c);
  }
  return out;
}
