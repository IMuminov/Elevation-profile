// What the Money page shows, worked out from the loads, the fill-ups and the typed costs. Pure: the work model gives each
// trip its fuel and each week its facts (docs/WEEKS_TRIPS_PLAN.md §4.4, §4.7); the ledger does all the arithmetic.
import type { Fillup } from '../fuel/fillups';
import type { Load } from '../loads/api';
import type { FuelRecord } from '../loads/fuelRecord';
import { groupByWeek, localDate, mondayOf } from '../loads/weeks';
import type { CostSettings } from '../money/costs';
import { weekMoney, type LedgerInputs, type WeekMoney } from '../money/ledger';
import { groupMonths, type MonthTotals } from '../money/months';
import type { Settlement } from '../money/settlement';
import { settledLookup } from '../money/settled';
import { ledgerOf } from '../work/ledgerOf';
import { buildWork } from '../work/model';
import type { WorkModel } from '../work/types';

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
  /** The work model the figures stand on. */
  work: WorkModel;
  today: string;
  /** Loads with no readable date (they are in no week). */
  undated: Load[];
}

/** The sources the model reads besides the loads: the fill-ups and the saved (priced) fuel estimates by load id. */
export interface MoneySources { fillups: readonly Fillup[]; estimates: ReadonlyMap<string, FuelRecord> }

export function buildModel(
  loads: readonly Load[], src: MoneySources, costs: CostSettings, now: number, settlements: readonly Settlement[] = [],
): MoneyModel {
  const work = buildWork({
    loads, fillups: src.fillups, settlements, costs, estimates: Object.fromEntries(src.estimates), edits: {}, facts: [], enrich: {}, now,
  });
  const inputs = ledgerOf(work, costs, settledLookup(settlements, loads));
  const settledWeeks = settlements.map((s) => s.periodStart);
  const today = localDate(now);
  const grouped = groupByWeek(loads, now, inputs);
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
  return { weeks, months, inputs, work, today, undated };
}
