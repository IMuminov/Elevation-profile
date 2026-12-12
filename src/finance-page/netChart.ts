// Net profit by week (design G1) for Money → Week and Money → Month, built on src/chart/columns.ts. The columns and the
// average are worked out by pure functions (weekColumns, monthColumns), tested without a DOM.
import { columnWindow } from '../chart/chartLayout';
import { columnChart, type Column } from '../chart/columns';
import { weekLabel } from '../loads/weeks';
import { monthLabel, type MonthTotals } from '../money/months';
import { usdWhole } from '../money/summary';
import type { WeekEntry } from './model';

const tickOf = (monday: string, today: string): string => weekLabel(monday, today).range.split(' – ')[0] ?? monday;

/** Up to `n` weeks around the selected one (`index` into the newest-first `weeks`), oldest first. Pure. */
export function weekColumns(weeks: readonly WeekEntry[], index: number, today: string, n: number): Column[] {
  const [first, last] = columnWindow(weeks.length, index, n);
  return weeks.slice(first, last + 1).reverse().map((w) => {
    const l = weekLabel(w.key, today);
    return { id: w.key, value: w.money.netUsd, name: `${l.name} · ${l.range}`, tick: tickOf(w.key, today) };
  });
}

/**
 * The newest `n` columns of the months (newest first), oldest first, grouped under their months: a week across two
 * months is a column in each (its days' share). The average is per WEEK: a split week counts once, at its whole net (the
 * sum of its parts in every month), so "over N weeks" names real weeks. Pure.
 */
export function monthColumns(months: readonly MonthTotals[], today: string, n: number): { columns: Column[]; average: { value: number; count: number } | null } {
  const all = [...months].reverse().flatMap((m) => [...m.weeks].reverse().map((w) => ({ m, w })));
  const shown = all.slice(Math.max(0, all.length - n));
  const columns = shown.map(({ m, w }) => {
    const month = monthLabel(m.key);
    const l = weekLabel(w.monday, today);
    return {
      id: `${m.key}:${w.monday}`, value: w.netUsd, group: month.slice(0, 3), tick: tickOf(w.monday, today),
      name: `${month}, ${l.name} · ${l.range}${w.days < 7 ? ` (${w.days} ${w.days === 1 ? 'day' : 'days'} in ${month.split(' ')[0]})` : ''}`,
    };
  });
  // each week shown, at its whole net (all of its parts, shown or not); unknown nets are left out
  const whole = new Map<string, number | null>();
  for (const { w } of shown) whole.set(w.monday, null);
  for (const { w } of all) {
    if (!whole.has(w.monday) || w.netUsd === null) continue;
    whole.set(w.monday, (whole.get(w.monday) ?? 0) + w.netUsd);
  }
  const known = [...whole.values()].filter((v): v is number => v !== null);
  const average = known.length ? { value: known.reduce((t, v) => t + v, 0) / known.length, count: known.length } : null;
  return { columns, average };
}

const EMPTY = 'The chart compares weeks: it shows once there are two.';

/**
 * The Week chart: up to `n` weeks around the selected one (`index` into the newest-first `weeks`), oldest on the left.
 * Tapping a column, or moving to it with the arrow keys, selects that week.
 */
export function weekNetChart(weeks: readonly WeekEntry[], index: number, today: string, n: number, pick: (i: number) => void): HTMLElement {
  return columnChart({
    title: 'Net profit by week',
    columns: weekColumns(weeks, index, today, n),
    selected: weeks[index]?.key ?? null,
    format: usdWhole,
    selectOnArrow: true,
    empty: EMPTY,
    onActivate: (id) => { const i = weeks.findIndex((w) => w.key === id); if (i >= 0) pick(i); },
  });
}

/** The Month chart: the newest `n` weeks grouped under their months (a week across two months shows in each, by days). */
export function monthNetChart(months: readonly MonthTotals[], today: string, n: number, openWeek: (monday: string) => void): HTMLElement {
  const { columns, average } = monthColumns(months, today, n);
  return columnChart({
    title: 'Net profit by week, by month',
    columns, average,
    format: usdWhole,
    empty: EMPTY,
    onActivate: (id) => openWeek(id.slice(id.indexOf(':') + 1)),
  });
}
