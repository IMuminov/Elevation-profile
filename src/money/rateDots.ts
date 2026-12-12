// Data for the rate-per-mile dot strip (design G3): one dot per load, and the break-even line it is read against. Pure.
import type { LoadMoney } from './ledger';

export interface RateDot {
  id: string;
  /** The load's name (route). */
  name: string;
  /** What each loaded mile earned after the company's cut. */
  perMile: number;
  miles: number;
}

/**
 * The dots of some loads, in the order given: gross after the cut ÷ loaded miles. A load with no rate or no loaded miles
 * has no dot (it is said so by the chart's note, not drawn at $0).
 */
export function rateDots(loads: readonly { id: string; name: string; money: Pick<LoadMoney, 'grossUsd' | 'cutUsd' | 'loadedMiles'> }[]): RateDot[] {
  const out: RateDot[] = [];
  for (const l of loads) {
    const { grossUsd, cutUsd, loadedMiles } = l.money;
    if (grossUsd === null || cutUsd === null || !loadedMiles || loadedMiles <= 0) continue;
    out.push({ id: l.id, name: l.name, perMile: (grossUsd - cutUsd) / loadedMiles, miles: loadedMiles });
  }
  return out;
}

/**
 * The break-even of several weeks as one number: Σ costs ÷ Σ miles, with each week's break-even parts (its costs and the
 * loaded miles of its loads whose fuel is known — `WeekMoney.breakEvenCostsUsd` / `breakEvenMiles`). A week without a
 * break-even of its own (no fuel known, or no such miles) adds nothing. Null when no week has one.
 */
export function combinedBreakEven(weeks: readonly { breakEvenCostsUsd: number | null; breakEvenMiles: number }[]): number | null {
  const known = weeks.filter((w): w is { breakEvenCostsUsd: number; breakEvenMiles: number } => w.breakEvenCostsUsd !== null && w.breakEvenMiles > 0);
  const mi = known.reduce((t, w) => t + w.breakEvenMiles, 0);
  return mi > 0 ? known.reduce((t, w) => t + w.breakEvenCostsUsd, 0) / mi : null;
}

/** The weeks (Mondays) whose loads count in a month: as in groupMonths, a week's loads count in the month of its Thursday. */
export function weeksCountedIn(monthKey: string, mondays: readonly string[]): string[] {
  return mondays.filter((m) => new Date(Date.parse(`${m}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 7) === monthKey);
}
