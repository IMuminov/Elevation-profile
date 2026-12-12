// Rate per mile, one dot per load, against the break-even (design G3), for Money → Week and a month's screen.
import { dotStrip } from '../chart/dotStrip';
import { routeTitle } from '../loads/format';
import { combinedBreakEven, rateDots, weeksCountedIn, type RateDot } from '../money/rateDots';
import { usdCents } from '../money/summary';
import type { WeekEntry } from './model';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/**
 * The dots of some weeks (`entries` newest first): oldest week first, the loads of a week in their order; and how many
 * loads have no dot (no rate or no miles). Pure.
 */
export function rateStripData(entries: readonly WeekEntry[]): { dots: RateDot[]; loads: number; missing: number } {
  const loads = [...entries].reverse().flatMap((e) => e.loads.map((l, i) => ({ id: l.id, name: routeTitle(l), money: e.money.loads[i]! })));
  const dots = rateDots(loads);
  return { dots, loads: loads.length, missing: loads.length - dots.length };
}

/** The weeks counted in a month (as groupMonths counts loads: by the week's Thursday) and their combined break-even. Pure. */
export function monthRateWeeks(monthKey: string, weeks: readonly WeekEntry[]): { weeks: WeekEntry[]; breakEven: number | null } {
  const keys = new Set(weeksCountedIn(monthKey, weeks.map((w) => w.key)));
  const inMonth = weeks.filter((w) => keys.has(w.key));
  return { weeks: inMonth, breakEven: combinedBreakEven(inMonth.map((w) => w.money)) };
}

function strip(entries: readonly WeekEntry[], breakEven: number | null, scope: string): HTMLElement {
  const { dots, loads: count, missing } = rateStripData(entries);
  return dotStrip({
    title: 'Rate per mile',
    dots: dots.map((d) => ({ id: d.id, name: d.name, value: d.perMile })),
    reference: breakEven === null ? null : { name: 'Break-even', value: breakEven },
    format: usdCents,
    empty: count < 2 ? `Two loads ${scope} are needed to compare their rates.` : `Two loads with a rate and miles ${scope} are needed to compare their rates.`,
    note: [
      'After the company cut, per loaded mile.',
      missing > 0 ? `${plural(missing, 'load')} with no rate or no miles ${missing === 1 ? 'is' : 'are'} not shown.` : null,
    ].filter(Boolean).join(' '),
  });
}

/** The week's loads against the week's break-even. */
export const weekRateChart = (e: WeekEntry): HTMLElement => strip([e], e.money.breakEvenPerMile, 'this week');

/** A month's loads (the weeks counted in it, `weeks` newest first) against their combined break-even. */
export function monthRateChart(monthKey: string, weeks: readonly WeekEntry[]): HTMLElement {
  const m = monthRateWeeks(monthKey, weeks);
  return strip(m.weeks, m.breakEven, 'this month');
}
