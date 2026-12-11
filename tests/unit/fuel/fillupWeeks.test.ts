import { describe, expect, it } from 'vitest';
import { fillupWeekKey, fillupWeeks } from '../../../src/fuel/fillupWeeks';
import { parseFillups } from '../../../src/fuel/fillups';

const rec = (id: string, when: string, gallons = 100, pricePerGal = 4) => ({
  id, gallons, pricePerGal, totalUsd: gallons * pricePerGal, when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: '2026-12-10T12:00:00.000Z',
});

describe('fillupWeekKey', () => {
  it('is the Monday of the day the person saw', () => {
    expect(fillupWeekKey({ when: '2026-12-08T15:45', whenIsNow: false })).toBe('2026-12-07'); // a Tuesday
    expect(fillupWeekKey({ when: '2026-12-13', whenIsNow: false })).toBe('2026-12-07'); // the Sunday still belongs to that week
    expect(fillupWeekKey({ when: 'nonsense', whenIsNow: false })).toBeNull();
  });
});

describe('fillupWeeks', () => {
  it('groups newest first and totals each week', () => {
    const weeks = fillupWeeks(parseFillups([rec('a', '2026-12-08T10:00'), rec('b', '2026-12-09T10:00', 50), rec('c', '2026-12-01T10:00')]), '2026-12-07');
    expect(weeks.map((w) => w.key)).toEqual(['2026-12-07', '2026-11-30']);
    expect(weeks[0]!.fillups.map((f) => f.id)).toEqual(['b', 'a']);
    expect(weeks[0]!.totals).toMatchObject({ count: 2, gallons: 150, spendUsd: 600 });
  });
  it('always has the current week, and keeps empty weeks between the others', () => {
    expect(fillupWeeks([], '2026-12-07').map((w) => w.key)).toEqual(['2026-12-07']);
    const weeks = fillupWeeks(parseFillups([rec('a', '2026-11-18T10:00')]), '2026-12-07');
    expect(weeks.map((w) => w.key)).toEqual(['2026-12-07', '2026-11-30', '2026-11-23', '2026-11-16']);
    expect(weeks[1]!.totals.count).toBe(0);
  });
  it('ignores a fill-up whose date cannot be read', () => {
    expect(fillupWeeks(parseFillups([rec('x', 'soon')]), '2026-12-07')[0]!.fillups).toEqual([]);
  });
});
