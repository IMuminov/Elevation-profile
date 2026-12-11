import { describe, expect, it } from 'vitest';
import { daysByMonth, groupMonths, monthLabel } from '../../../src/money/months';

describe('daysByMonth', () => {
  it('a week inside a month is one entry', () => expect(daysByMonth('2026-12-07')).toEqual([{ month: '2026-12', days: 7 }]));
  it('a week across a month end is split by days', () => expect(daysByMonth('2026-11-30')).toEqual([{ month: '2026-11', days: 1 }, { month: '2026-12', days: 6 }]));
  it('across a year end', () => expect(daysByMonth('2026-12-28')).toEqual([{ month: '2026-12', days: 4 }, { month: '2027-01', days: 3 }]));
});

describe('groupMonths', () => {
  it('adds up the weeks of a month, newest month first', () => {
    const m = groupMonths([
      { monday: '2026-12-07', grossUsd: 1800, netUsd: 700, loads: 2 },
      { monday: '2026-12-14', grossUsd: 1000, netUsd: 300, loads: 1 },
      { monday: '2026-11-09', grossUsd: 500, netUsd: null, loads: 1 },
    ]);
    expect(m.map((x) => x.key)).toEqual(['2026-12', '2026-11']);
    expect(m[0]).toMatchObject({ grossUsd: 2800, netUsd: 1000, loads: 3 });
    expect(m[1]).toMatchObject({ grossUsd: 500, netUsd: null, loads: 1 });
  });
  it('splits a week across two months by days and counts its loads once (Thursday rule)', () => {
    const m = groupMonths([{ monday: '2026-11-30', grossUsd: 700, netUsd: 350, loads: 2 }]);
    const nov = m.find((x) => x.key === '2026-11')!;
    const dec = m.find((x) => x.key === '2026-12')!;
    expect(nov.grossUsd).toBeCloseTo(100, 9);
    expect(dec.grossUsd).toBeCloseTo(600, 9);
    expect(nov.netUsd! + dec.netUsd!).toBeCloseTo(350, 9);
    expect(nov.loads + dec.loads).toBe(2);
    expect(dec.loads).toBe(2); // Thursday Dec 3
  });
  it('labels a month', () => expect(monthLabel('2026-12')).toBe('December 2026'));
});
