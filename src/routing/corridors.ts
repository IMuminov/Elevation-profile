// Other ways to go (pure): the hub city an extra route is steered through when the router offers too few routes. A hub
// must be a real alternative: well away from every route already found, not a long way round, and not next to either
// end (src/config.ts CORRIDOR). The best is the one with the least detour.
import { CORRIDOR } from '../config';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';

export interface Hub {
  name: string;
  at: LngLat;
}

export interface CorridorRules {
  maxDetour: number;
  minOffsetM: number;
  offsetShare: number;
  endShare: number;
}

/** The shortest straight-line distance (m) from `p` to a route, checked at no more than `maxPoints` of its points. */
export function distanceToRoute(p: LngLat, coords: readonly LngLat[], maxPoints = 1500): number {
  if (!coords.length) return Infinity;
  const step = Math.max(1, Math.floor(coords.length / maxPoints));
  let best = Infinity;
  for (let i = 0; i < coords.length; i += step) best = Math.min(best, haversine(p, coords[i]!));
  return Math.min(best, haversine(p, coords[coords.length - 1]!));
}

/** Hubs that would give a different route from `a` to `b` than every route in `routes`, least detour first. */
export function corridorHubs(
  a: LngLat,
  b: LngLat,
  routes: ReadonlyArray<readonly LngLat[]>,
  hubs: ReadonlyArray<readonly [string, readonly [number, number]]> = CORRIDOR.hubs,
  rules: CorridorRules = CORRIDOR,
): Hub[] {
  const direct = haversine(a, b);
  if (!(direct > 0)) return [];
  const offset = Math.max(rules.minOffsetM, rules.offsetShare * direct);
  const out: Array<Hub & { detour: number }> = [];
  for (const [name, [lng, lat]] of hubs) {
    const at: LngLat = [lng, lat];
    const da = haversine(a, at), db = haversine(at, b);
    if (da < rules.endShare * direct || db < rules.endShare * direct) continue;
    const detour = (da + db) / direct;
    if (detour > rules.maxDetour) continue;
    if (routes.some((r) => distanceToRoute(at, r) < offset)) continue;
    out.push({ name, at, detour });
  }
  return out.sort((x, y) => x.detour - y.detour).map(({ name, at }) => ({ name, at }));
}
