// What the Finance page shows, worked out from the loads and the typed costs. Pure: the ledger does all the arithmetic.
import type { Load } from '../loads/api';
import { groupByWeek, localDate, mondayOf, type FuelLookup } from '../loads/weeks';
import type { CostSettings } from '../money/costs';
import { ledgerInputs, weekMoney, type LedgerInputs, type WeekMoney } from '../money/ledger';
import type { MeasuredLoad } from '../money/measured';
import { groupMonths, type MonthTotals } from '../money/months';

export interface WeekEntry {
  /** Monday's ISO date. */
  key: string;
  loads: Load[];
  money: WeekMoney;
}
export interface MoneyModel {
  /** Newest first; always holds the current week, even with no loads in it. Undated loads are left out. */
  weeks: WeekEntry[];
  months: MonthTotals[];
  inputs: LedgerInputs;
  today: string;
}

export function buildModel(
  loads: readonly Load[], fuel: FuelLookup, costs: CostSettings, measured: (id: string) => MeasuredLoad | null | undefined, now: number,
): MoneyModel {
  const inputs = ledgerInputs(fuel, costs, measured);
  const today = localDate(now);
  const dated = groupByWeek(loads, fuel, now, inputs).filter((w): w is typeof w & { key: string } => w.key !== null);
  const weeks: WeekEntry[] = dated.map((w) => ({ key: w.key, loads: w.loads, money: weekMoney(w.key, w.loads, inputs, today) }));
  const thisWeek = mondayOf(today);
  if (!weeks.some((w) => w.key === thisWeek)) {
    // keep the list newest first: the current week goes before every older one
    const at = weeks.findIndex((w) => w.key < thisWeek);
    weeks.splice(at < 0 ? weeks.length : at, 0, { key: thisWeek, loads: [], money: weekMoney(thisWeek, [], inputs, today) });
  }
  const months = groupMonths(weeks.map((w) => ({ monday: w.key, grossUsd: w.money.grossUsd, netUsd: w.money.netUsd, loads: w.loads.length })));
  return { weeks, months, inputs, today };
}
