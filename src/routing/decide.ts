// Which route is best for the owner (pure). The factors are checked in the owner's order: bad weather, then
// the time to get there, then money (tolls + fuel), then miles; climb only settles what is still even. A factor decides
// between two routes only when they differ by at least its margin (DECIDE in src/config.ts); otherwise the next factor decides. Unknown values (a forecast still
// loading, tolls not priced, a climb not measured yet) are skipped.
import { DECIDE } from '../config';
import { MIN_COVERED } from '../weather/routesCompare';

export type Factor = 'weather' | 'cost' | 'time' | 'miles' | 'climb';
export const FACTORS: readonly Factor[] = ['weather', 'time', 'cost', 'miles', 'climb'];

export interface RouteWeatherFacts {
  /** Lower is better (src/weather/routesCompare.ts). */
  score: number;
  /** Share of the route's places with a forecast (0..1). */
  covered: number;
  /** "Snow", "Black ice likely"; null when clear. */
  worst: string | null;
  /** "Vail, CO" */
  where: string | null;
  /** "Mon 22:00" */
  when: string | null;
}

export interface RouteFacts {
  index: number;
  title: string;
  weather: RouteWeatherFacts | null;
  /** Tolls + fuel (dollars); null when the tolls are not fully priced. */
  cost: number | null;
  tolls: number | null;
  fuel: number;
  /** Driving time (s); 0 when unknown. */
  seconds: number;
  /** Time from leaving to arriving (s); 0 when unknown. */
  tripS: number;
  /** "Tue 14:30": when it gets there; null when unknown. */
  arrive: string | null;
  meters: number;
  /** Total climb (m); null until measured. */
  climbM: number | null;
  /** The toll road, bridge or tunnel on it that trucks may not use; absent or null: none known. */
  banned?: string | null;
  /** Some tolls priced and some not: what is known, and how many are missing (`cost` is null then). */
  partTolls?: { usd: number; unpriced: number } | null;
}

export type Margins = Record<Factor, number>;
export const MARGINS: Margins = {
  weather: DECIDE.weatherScore,
  cost: DECIDE.costUsd,
  time: DECIDE.timeS,
  miles: DECIDE.distanceM,
  climb: DECIDE.climbM,
};

/** A route's value for one factor (lower is better), or null when it is not known. */
export function valueOf(r: RouteFacts, f: Factor): number | null {
  switch (f) {
    case 'weather':
      return r.weather && r.weather.covered >= MIN_COVERED ? r.weather.score : null;
    case 'cost':
      return r.cost;
    case 'time':
      return r.tripS > 0 ? r.tripS : null;
    case 'miles':
      return r.meters > 0 ? r.meters : null;
    case 'climb':
      return r.climbM;
  }
}

export interface Duel {
  /** The better route's index; null when no factor differs by its margin. */
  winner: number | null;
  /** The factor that decided. */
  by: Factor | 'banned' | null;
}

/** The better of two routes, and the factor that decided it. */
export function duel(a: RouteFacts, b: RouteFacts, margins: Margins = MARGINS): Duel {
  // a route a truck may not drive is never the better one
  if (!a.banned !== !b.banned) return { winner: a.banned ? b.index : a.index, by: 'banned' };
  for (const f of FACTORS) {
    const va = valueOf(a, f);
    const vb = valueOf(b, f);
    if (va === null || vb === null) continue;
    if (Math.abs(va - vb) >= margins[f]) return { winner: va < vb ? a.index : b.index, by: f };
  }
  return { winner: null, by: null };
}

/**
 * The routes' indexes, best first: each route scores a point for every other route it beats; ties keep the router's
 * order (its first route is the fastest it found).
 */
export function rankRoutes(routes: readonly RouteFacts[], margins: Margins = MARGINS): number[] {
  const wins = new Map<number, number>(routes.map((r) => [r.index, 0]));
  for (let i = 0; i < routes.length; i++) {
    for (let j = i + 1; j < routes.length; j++) {
      const d = duel(routes[i]!, routes[j]!, margins);
      if (d.winner !== null) wins.set(d.winner, (wins.get(d.winner) ?? 0) + 1);
    }
  }
  return routes
    .map((r, order) => ({ i: r.index, w: wins.get(r.index) ?? 0, order, ban: r.banned ? 1 : 0 }))
    .sort((x, y) => x.ban - y.ban || y.w - x.w || x.order - y.order)
    .map((x) => x.i);
}

/** For one factor: which of the two is clearly better ('a', 'b' or null) and by how much (always ≥ 0; null unknown). */
export interface FactorCompare {
  factor: Factor;
  better: 'a' | 'b' | null;
  diff: number | null;
}

export function compareFactors(a: RouteFacts, b: RouteFacts, margins: Margins = MARGINS): FactorCompare[] {
  return FACTORS.map((f) => {
    const va = valueOf(a, f);
    const vb = valueOf(b, f);
    if (va === null || vb === null) return { factor: f, better: null, diff: null };
    const diff = Math.abs(va - vb);
    return { factor: f, better: diff >= margins[f] ? (va < vb ? 'a' : 'b') : null, diff };
  });
}

/** The rival shown against the best route: the one the user picked, else the selected route, else the runner-up. */
export function pickRival(order: readonly number[], selected: number, wanted: number | null): number | null {
  const best = order[0];
  if (best === undefined || order.length < 2) return null;
  if (wanted !== null && wanted !== best && order.includes(wanted)) return wanted;
  if (selected !== best && order.includes(selected)) return selected;
  return order[1]!;
}
