// What the Money page shows, worked out from the loads and the typed costs. Pure: the ledger does all the arithmetic.
import type { Load } from '../loads/api';
import { groupByWeek, localDate, mondayOf, type FuelLookup } from '../loads/weeks';
import type { CostSettings } from '../money/costs';
import { ledgerInputs, weekMoney, type LedgerInputs, type WeekMoney } from '../money/ledger';
import type { MeasuredLoad } from '../money/measured';
import { groupMonths, type MonthTotals } from '../money/months';
import type { Settlement } from '../money/settlement';
import { settledLookup } from '../money/settled';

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
  /** Loads with no readable date (they are in no week). */
  undated: Load[];
}

export function buildModel(
  loads: readonly Load[], fuel: FuelLookup, costs: CostSettings, measured: (id: string) => MeasuredLoad | null | undefined, now: number, settlements: readonly Settlement[] = [],
): MoneyModel {
  const inputs = ledgerInputs(fuel, costs, measured, settledLookup(settlements, loads));
  const settledWeeks = settlements.map((s) => s.periodStart);
  const today = localDate(now);
  const grouped = groupByWeek(loads, fuel, now, inputs);
  const dated = grouped.filter((w): w is typeof w & { key: string } => w.key !== null);
  const undated = grouped.filter((w) => w.key === null).flatMap((w) => w.loads);
  const weeks: WeekEntry[] = dated.map((w) => ({ key: w.key, loads: w.loads, money: weekMoney(w.key, w.loads, inputs, today) }));
  // the current week and every week the carrier settled are always there, even with no loads in them
  for (const key of new Set([mondayOf(today), ...settledWeeks.map(mondayOf)])) {
    if (weeks.some((w) => w.key === key)) continue;
    // keep the list newest first
    const at = weeks.findIndex((w) => w.key < key);
    weeks.splice(at < 0 ? weeks.length : at, 0, { key, loads: [], money: weekMoney(key, [], inputs, today) });
  }
  const months = groupMonths(weeks.map((w) => ({ monday: w.key, grossUsd: w.money.grossUsd, netUsd: w.money.netUsd, loads: w.loads.length })));
  return { weeks, months, inputs, today, undated };
}
