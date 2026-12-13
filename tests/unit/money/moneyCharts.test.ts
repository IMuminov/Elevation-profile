// The pure parts of the net chart (G1, netChart.ts): which weeks it shows and its per-week average. The rate dots of G3
// (rateChart.ts) went with the Money page in Weeks Part 12.
import { describe, expect, it } from 'vitest';
import type { WeekMoney } from '../../../src/money/ledger';
import { groupMonths } from '../../../src/money/months';
import type { WeekEntry } from '../../../src/finance-page/model';
import { monthColumns, weekColumns } from '../../../src/finance-page/netChart';

const TODAY = '2026-12-09';
/** Newest first, as the model keeps them: Dec 7, Nov 30, Nov 23, … */
const mondays = ['2026-12-07', '2026-11-30', '2026-11-23', '2026-11-16', '2026-11-09', '2026-11-02'];
const entry = (key: string, net: number | null): WeekEntry => ({ key, loads: [], money: { netUsd: net, grossUsd: 0 } as WeekMoney });
const weeks = mondays.map((k, i) => entry(k, i === 2 ? null : 100 * (i + 1)));

describe('weekColumns (G1 on Week)', () => {
  it('the newest n weeks, oldest on the left, when the selected one is among them', () => {
    const c = weekColumns(weeks, 1, TODAY, 4);
    expect(c.map((x) => x.id)).toEqual(['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']);
    expect(c.map((x) => x.value)).toEqual([400, null, 200, 100]);
    expect(c.at(-1)!.name).toBe('This week · Dec 7 – 13');
    expect(c.at(-1)!.tick).toBe('Dec 7');
  });
  it('an older selected week: the window ends at it', () => {
    expect(weekColumns(weeks, 5, TODAY, 3).map((x) => x.id)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16']);
  });
  it('fewer weeks than fit: all of them', () => {
    expect(weekColumns(weeks.slice(0, 2), 0, TODAY, 12)).toHaveLength(2);
  });
});

describe('monthColumns (G1 on Month)', () => {
  // Nov 30 – Dec 6 is split: 1 day in November, 6 in December
  const months = groupMonths([
    { monday: '2026-12-07', grossUsd: 0, netUsd: 700, loads: 1 },
    { monday: '2026-11-30', grossUsd: 0, netUsd: 1400, loads: 1 },
    { monday: '2026-11-23', grossUsd: 0, netUsd: 350, loads: 1 },
  ]);
  it('a column per week per month, oldest first, grouped under the month; a split week in each month by days', () => {
    const { columns } = monthColumns(months, TODAY, 12);
    expect(columns.map((c) => c.id)).toEqual(['2026-11:2026-11-23', '2026-11:2026-11-30', '2026-12:2026-11-30', '2026-12:2026-12-07']);
    expect(columns.map((c) => c.group)).toEqual(['Nov', 'Nov', 'Dec', 'Dec']);
    expect(columns.map((c) => c.value)).toEqual([350, 200, 1200, 700]);
    expect(columns[1]!.name).toBe('November 2026, Last week · Nov 30 – Dec 6 (1 day in November)');
  });
  it('the average counts a split week once, at its whole net: (350 + 1400 + 700) / 3 weeks, not / 4 columns', () => {
    const { average } = monthColumns(months, TODAY, 12);
    expect(average!.count).toBe(3);
    expect(average!.value).toBeCloseTo((350 + 1400 + 700) / 3, 9);
  });
  it('the newest n columns; a split week cut by the window still counts at its whole net', () => {
    const { columns, average } = monthColumns(months, TODAY, 2);
    expect(columns.map((c) => c.id)).toEqual(['2026-12:2026-11-30', '2026-12:2026-12-07']);
    expect(average).toEqual({ value: (1400 + 700) / 2, count: 2 });
  });
  it('no known net: no average', () => {
    expect(monthColumns(groupMonths([{ monday: '2026-12-07', grossUsd: 0, netUsd: null, loads: 1 }]), TODAY, 12).average).toBeNull();
  });
});
