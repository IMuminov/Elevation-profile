// Groups loads into Monday–Sunday weeks (PLAN §2.1) and totals them. Pure.
import type { Load } from './api';
import { defaultCosts } from '../money/costs';
import { ledgerInputs, weekMoney, type LedgerInputs } from '../money/ledger';
import { isLive } from './live';
import { parseStopWhen, stopInstant } from './time';

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const dayNumber = (date: string): number => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) / DAY;
};
const dateOf = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);
/** ISO date of the Monday of the week holding `date` (1970-01-01 was a Thursday). */
export const mondayOf = (date: string): string => { const n = dayNumber(date); return dateOf(n - ((n + 3) % 7)); };

/** The device's calendar date for `now`, as 'YYYY-MM-DD'. */
export function localDate(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const todayKey = (now: number): string => mondayOf(localDate(now));

/**
 * The week a load counts in, keyed by its Monday: its delivery date's week; but a Monday delivery of a load picked up
 * before that Monday counts in the week before. No delivery date: the pickup date's week. Neither: null.
 */
export function weekKeyOf(load: Load): string | null {
  if (load.settledWeek) return load.settledWeek; // a settled load counts in its pay week (src/money/settled.ts)
  const del = parseStopWhen(load.delivery?.when)?.date;
  const pick = parseStopWhen(load.pickup?.when)?.date;
  if (del) {
    const monday = mondayOf(del);
    return del === monday && pick !== undefined && pick < del ? dateOf(dayNumber(monday) - 7) : monday;
  }
  return pick ? mondayOf(pick) : null;
}

export interface FuelCost { costUsd: number | null; gallons?: number }
export type FuelLookup = ReadonlyMap<string, FuelCost>;

export interface Week {
  /** Monday's ISO date; null for the "Undated" group. */
  key: string | null;
  loads: Load[];
  grossUsd: number;
  noRate: number;
  miles: number;
  /** Sum of the loads' fuel (measured, else the saved estimate); null while no load of the week has one. */
  fuelUsd: number | null;
  /** The company's share of the gross (LOADS_UI.companyCutPercent of each load's rate). */
  companyUsd: number;
  /** Σ of the loads' net (src/money/ledger.ts: after the cut, fuel, DEF and tolls); null while none is known. */
  afterFuelUsd: number | null;
  /** The week's net profit (src/money/ledger.ts `weekMoney`: after the fixed costs too): the figure Finance shows. Null while no load's net is known. */
  netUsd: number | null;
  /** Loads with a rate whose fuel is not known yet (their net is pending). */
  pendingFuel: number;
  hasLive: boolean;
}

const savedAt = (l: Load): number => { const t = Date.parse(l.addedAt ?? l.updatedAt ?? ''); return Number.isNaN(t) ? 0 : t; };
const pickupAt = (l: Load): number => stopInstant(l.pickup, 'start') ?? stopInstant(l.delivery, 'end') ?? 0;

/** Weeks newest first, "Undated" last. In a week a live load comes first, then the latest pickup first. */
export function groupByWeek(
  loads: readonly Load[], fuel: FuelLookup, now: number, money: Partial<Pick<LedgerInputs, 'costs' | 'measured' | 'settled'>> = {},
): Week[] {
  const inputs = ledgerInputs(fuel, money.costs ?? defaultCosts(), money.measured, money.settled);
  const groups = new Map<string | null, Load[]>();
  for (const l of loads) {
    const k = weekKeyOf(l);
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const build = (key: string | null, list: Load[]): Week => {
    const live = new Set(list.filter((l) => isLive(l, now)).map((l) => l.id));
    const sorted = key === null
      ? [...list].sort((a, b) => savedAt(b) - savedAt(a))
      : [...list].sort((a, b) => Number(live.has(b.id)) - Number(live.has(a.id)) || pickupAt(b) - pickupAt(a) || savedAt(b) - savedAt(a));
    const m = weekMoney(key, sorted, inputs, localDate(now));
    return {
      key, loads: sorted, grossUsd: m.grossUsd, noRate: m.noRate, companyUsd: m.cutUsd, miles: m.miles, fuelUsd: m.fuelUsd,
      afterFuelUsd: m.loadsNetUsd, netUsd: m.netUsd, pendingFuel: m.pendingFuel, hasLive: live.size > 0,
    };
  };
  const dated = [...groups.keys()].filter((k): k is string => k !== null).sort().reverse().map((k) => build(k, groups.get(k)!));
  const undated = groups.get(null);
  return undated ? [...dated, build(null, undated)] : dated;
}

const md = (date: string): string => { const [, m, d] = date.split('-').map(Number) as [number, number, number]; return `${MONTHS[m - 1]} ${d}`; };

/**
 * "This week" / "Last week" / "3 weeks ago" / "Next week" + "Dec 7 – 13" (or "Dec 28 – Jan 3" across a month).
 * `today` may be any date of the current week (a plain date or its Monday): it is normalised to its Monday here.
 */
export function weekLabel(key: string | null, today: string): { name: string; range: string } {
  if (key === null) return { name: 'Undated', range: '' };
  const diff = Math.round((dayNumber(mondayOf(today)) - dayNumber(mondayOf(key))) / 7);
  const name = diff === 0 ? 'This week' : diff === 1 ? 'Last week' : diff === -1 ? 'Next week' : diff > 1 ? `${diff} weeks ago` : `In ${-diff} weeks`;
  const sunday = dateOf(dayNumber(key) + 6);
  return { name, range: `${md(key)} – ${key.slice(5, 7) === sunday.slice(5, 7) ? Number(sunday.slice(8)) : md(sunday)}` };
}
