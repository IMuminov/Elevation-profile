// Net profit by week (design G1) for Finance → Week and Finance → Month, built on src/chart/columns.ts.
import { columnWindow } from '../chart/chartLayout';
import { columnChart } from '../chart/columns';
import { weekLabel } from '../loads/weeks';
import { monthLabel, type MonthTotals } from '../money/months';
import { usdWhole } from '../money/summary';
import type { WeekEntry } from './model';

const tickOf = (monday: string, today: string): string => weekLabel(monday, today).range.split(' – ')[0] ?? monday;

/**
 * The Week chart: up to `n` weeks around the selected one (`index` into the newest-first `weeks`), oldest on the left.
 * Tapping a column, or moving to it with the arrow keys, selects that week.
 */
export function weekNetChart(weeks: readonly WeekEntry[], index: number, today: string, n: number, pick: (i: number) => void): HTMLElement {
  const [first, last] = columnWindow(weeks.length, index, n);
  const shown = weeks.slice(first, last + 1).reverse();
  return columnChart({
    title: 'Net profit by week',
    columns: shown.map((w) => {
      const l = weekLabel(w.key, today);
      return { id: w.key, value: w.money.netUsd, name: `${l.name} · ${l.range}`, tick: tickOf(w.key, today) };
    }),
    selected: weeks[index]?.key ?? null,
    format: usdWhole,
    selectOnArrow: true,
    slots: n,
    onActivate: (id) => { const i = weeks.findIndex((w) => w.key === id); if (i >= 0) pick(i); },
  });
}

/** The Month chart: the newest `n` weeks grouped under their months (a week across two months shows in each, by days). */
export function monthNetChart(months: readonly MonthTotals[], today: string, n: number, openWeek: (monday: string) => void): HTMLElement {
  const all = [...months].reverse().flatMap((m) => [...m.weeks].reverse().map((w) => ({ m, w })));
  const shown = all.slice(Math.max(0, all.length - n));
  return columnChart({
    title: 'Net profit by week, by month',
    columns: shown.map(({ m, w }) => {
      const month = monthLabel(m.key);
      const l = weekLabel(w.monday, today);
      return {
        id: `${m.key}:${w.monday}`, value: w.netUsd, group: month.slice(0, 3), tick: tickOf(w.monday, today),
        name: `${month}, ${l.name} · ${l.range}${w.days < 7 ? ` (${w.days} days in ${month.split(' ')[0]})` : ''}`,
      };
    }),
    format: usdWhole,
    slots: n,
    onActivate: (id) => openWeek(id.slice(id.indexOf(':') + 1)),
  });
}
