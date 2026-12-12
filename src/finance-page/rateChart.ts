// Rate per mile, one dot per load, against the break-even (design G3), for Finance → Week and a month's screen.
import { dotStrip } from '../chart/dotStrip';
import { routeTitle } from '../loads/format';
import { combinedBreakEven, rateDots, weeksCountedIn } from '../money/rateDots';
import { usdCents } from '../money/summary';
import type { WeekEntry } from './model';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

function strip(entries: readonly WeekEntry[], breakEven: number | null, scope: string): HTMLElement {
  // oldest week first, the loads of a week in their order
  const loads = [...entries].reverse().flatMap((e) => e.loads.map((l, i) => ({ id: l.id, name: routeTitle(l), money: e.money.loads[i]! })));
  const dots = rateDots(loads);
  const missing = loads.length - dots.length;
  return dotStrip({
    title: 'Rate per mile',
    dots: dots.map((d) => ({ id: d.id, name: d.name, value: d.perMile })),
    reference: breakEven === null ? null : { name: 'Break-even', value: breakEven },
    format: usdCents,
    empty: loads.length < 2 ? `Two loads ${scope} are needed to compare their rates.` : `Two loads with a rate and miles ${scope} are needed to compare their rates.`,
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
  const keys = new Set(weeksCountedIn(monthKey, weeks.map((w) => w.key)));
  const inMonth = weeks.filter((w) => keys.has(w.key));
  return strip(inMonth, combinedBreakEven(inMonth.map((w) => ({ breakEvenPerMile: w.money.breakEvenPerMile, miles: w.money.miles }))), 'this month');
}
