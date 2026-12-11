import type { Route } from '../types';
import { compare, fuelCost, type FuelInputs } from './economics';
import type { RouteTolls } from './match';
import type { TollFree } from './state';

const M_PER_MI = 1609.344;

export type TollKind =
  /** every charge priced from a verified tariff */
  | 'priced'
  /** some charges priced, at least one not */
  | 'partial'
  /** router says no tolls and the tariffs we hold agree */
  | 'free'
  /** router says no tolls, but no tariff data covers the area (or the check found a facility) */
  | 'free-unverified'
  /** the provider gives no toll information */
  | 'unknown';

export interface CandidateRow {
  index: number;
  route: Route;
  miles: number;
  hours: number;
  fuel: number;
  tollKind: TollKind;
  /** verified subtotal (dollars) */
  tolls: number;
  unpriced: number;
  /** fuel + tolls; null when tolls are not fully known */
  trip: number | null;
  extraMiles: number;
  extraHours: number;
  /** vs the selected route; positive = this route is cheaper; null unless both are fully priced */
  savings: number | null;
  breakEvenMiles: number | null;
  /** toll facilities used, e.g. "Pennsylvania Turnpike" */
  facilities: string[];
  tradeoff: string;
}

export interface Ranking {
  rows: CandidateRow[];
  /** index of the lowest estimated cost among the fully priced routes, when at least two are fully priced */
  best: number | null;
  /** why there is no ranking, when there is none */
  note: string | null;
}

const money = (x: number) => `$${Math.round(Math.abs(x))}`;
const miles = (x: number) => `${Math.abs(x) < 10 ? Math.abs(x).toFixed(1) : Math.round(Math.abs(x))} mi`;
const mins = (h: number) => {
  const m = Math.round(Math.abs(h) * 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};
const signed = (x: number, f: (v: number) => string) => (Math.abs(x) < 1e-9 ? `±${f(0)}` : `${x > 0 ? '+' : '−'}${f(x)}`);

function kindOf(t: RouteTolls | null, free: TollFree | null): TollKind {
  if (!t) return 'unknown';
  const charged = t.charges.filter((c) => c.kind !== 'no-charge');
  if (charged.length === 0) return free && (!free.checked || !free.free) ? 'free-unverified' : 'free';
  return t.complete ? 'priced' : 'partial';
}

/**
 * Cost comparison of every candidate against the selected one. Only fully priced routes are ranked, and the
 * winner is "lowest estimated cost among the routes compared" — never a claim about all possible routes.
 */
export function rankCandidates(
  routes: Route[],
  results: Array<RouteTolls | null>,
  free: Array<TollFree | null>,
  selected: number,
  f: FuelInputs,
): Ranking {
  const base = routes.map((route, index) => {
    const t = results[index] ?? null;
    const kind = kindOf(t, free[index] ?? null);
    const complete = kind === 'priced' || kind === 'free';
    return {
      index,
      route,
      kind,
      t,
      cost: { miles: route.distance / M_PER_MI, hours: route.duration / 3600, tolls: t?.known ?? 0, complete },
    };
  });
  const sel = base[selected] ?? base[0];
  if (!sel) return { rows: [], best: null, note: null };
  const rows: CandidateRow[] = base.map((b) => {
    const c = compare(sel.cost, b.cost, f);
    const fuel = fuelCost(b.cost.miles, f);
    const row: CandidateRow = {
      index: b.index,
      route: b.route,
      miles: b.cost.miles,
      hours: b.cost.hours,
      fuel,
      tollKind: b.kind,
      tolls: b.cost.tolls,
      unpriced: b.t?.unpriced ?? 0,
      trip: b.cost.complete ? fuel + b.cost.tolls : null,
      extraMiles: c.extraMiles,
      extraHours: c.extraHours,
      savings: b.index === sel.index ? null : c.savings,
      breakEvenMiles: c.breakEvenMiles,
      facilities: [
        ...new Set(
          (b.t?.charges ?? []).flatMap((x) => (x.kind === 'ticket' || x.kind === 'point') && x.facility ? [x.facility.name] : []),
        ),
      ],
      tradeoff: '',
    };
    // with one side unpriced, its total is at least fuel + known tolls. That bounds the difference one way only:
    // an unpriced selected route lets us say "saves at least", an unpriced candidate "costs at least … more".
    const lowerSel = fuelCost(sel.cost.miles, f) + sel.cost.tolls;
    const lowerAlt = fuel + b.cost.tolls;
    let bound: number | null = null;
    if (c.savings == null && b.cost.complete && !sel.cost.complete && lowerSel - lowerAlt > 0) bound = lowerSel - lowerAlt;
    if (c.savings == null && sel.cost.complete && !b.cost.complete && lowerSel - lowerAlt < 0) bound = lowerSel - lowerAlt;
    row.tradeoff = b.index === sel.index ? 'Selected route' : tradeoffOf(row, bound);
    return row;
  });
  const priced = rows.filter((r) => r.trip != null);
  let best: number | null = null;
  let note: string | null = null;
  if (rows.length < 2) note = 'Only one route was found, so there is nothing to compare it with.';
  else if (priced.length < 2) note = 'Fewer than two routes are fully priced, so they are not ranked by cost.';
  else best = priced.reduce((a, b) => (b.trip! < a.trip! ? b : a)).index;
  return { rows, best, note };
}

function tradeoffOf(r: CandidateRow, bound: number | null): string {
  const dist = `${signed(r.extraMiles, miles)}, ${signed(r.extraHours, mins)}`;
  if (r.savings == null && bound != null && Math.abs(bound) >= 0.005) {
    return bound > 0 ? `${dist}; saves at least ${money(bound)}` : `${dist}; costs at least ${money(bound)} more`;
  }
  if (r.savings == null) return `${dist}; cost difference unknown (unpriced tolls)`;
  if (Math.abs(r.savings) < 0.005) return `${dist}; same estimated cost`;
  return r.savings > 0 ? `${dist}; saves ${money(r.savings)}` : `${dist}; costs ${money(r.savings)} more`;
}
