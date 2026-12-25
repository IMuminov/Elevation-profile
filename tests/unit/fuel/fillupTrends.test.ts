import { describe, expect, it } from 'vitest';
import { fillupTrends, timeAxis, trendChange } from '../../../src/fuel/fillupTrends';
import type { Fillup } from '../../../src/fuel/fillups';

const fill = (day: number, p: Partial<Fillup> = {}): Fillup => ({
  id: `F${day}`, gallons: 100, pricePerGal: 3.5, totalUsd: 350, retailPerGal: null, receiptNo: null, odometer: 700, when: `2026-03-${String(day).padStart(2, '0')}T08:00`,
  whenIsNow: false, location: { lat: null, lng: null, label: 'Joplin, MO' }, addedAt: '', ...p,
});

describe('fillupTrends', () => {
  it('orders oldest first; the trend starts at the third and is weighted by gallons', () => {
    const t = fillupTrends([fill(7, { pricePerGal: 4, gallons: 200 }), fill(1, { pricePerGal: 3 }), fill(4, { pricePerGal: 3 })]);
    expect(t.points.map((p) => p.fillup.id)).toEqual(['F1', 'F4', 'F7']);
    expect(t.points.map((p) => p.priceTrend)).toEqual([null, null, 3.5]);
  });
  it('a fill-up without an MPG says why', () => {
    const t = fillupTrends([fill(1), fill(4, { odometer: null }), fill(7, { partial: true }), fill(10)]);
    expect(t.points.map((p) => p.mpg === null)).toEqual([true, true, true, false]);
    expect(t.points[1]!.mpgNote).toContain('No trip miles');
    expect(t.points[2]!.mpgNote).toContain('Partial');
  });
  it('an out-of-the-ordinary MPG is marked and left out of the trend and the arrow', () => {
    const list = [1, 3, 5, 7, 9, 11].map((d) => fill(d));
    const plain = fillupTrends(list);
    const odd = fillupTrends([...list, fill(13, { odometer: 2000 })]);
    expect(odd.points.at(-1)).toMatchObject({ unusual: true, mpgTrend: null });
    expect(odd.points.at(-1)!.mpgNote).toBeTruthy();
    expect(odd.mpgChange).toEqual(plain.mpgChange);
  });
  it('a fill-up with an unreadable time is left out; none gives no points', () => {
    expect(fillupTrends([fill(1, { when: 'soon' })]).points).toEqual([]);
    expect(fillupTrends([])).toEqual({ points: [], priceChange: null, mpgChange: null });
  });
});

describe('trendChange', () => {
  const xs = (...v: number[]) => v.map((value) => ({ value, weight: 1 }));
  it('compares the newest five with the five before', () => {
    expect(trendChange(xs(9, 4, 4, 4, 4, 4, 3, 3, 3, 3, 3))).toEqual({ now: 3, before: 4, change: -1, count: 5 });
  });
  it('compares fewer when there are fewer, and none under two each', () => {
    expect(trendChange(xs(4, 4, 5, 5, 5))?.count).toBe(2);
    expect(trendChange(xs(4, 4, 5))).toBeNull();
  });
});

describe('timeAxis', () => {
  const at = (m: number, d: number) => new Date(2026, m - 1, d).getTime();
  const over = (a: number, b: number) => timeAxis(a, b, (t) => ((t - a) / (b - a)) * 100, 12).map((x) => x.text);
  it('names the months, the first one giving way to a close second', () => {
    expect(over(at(1, 3), at(3, 20))).toEqual(['Jan', 'Feb', 'Mar']);
    expect(over(at(1, 30), at(3, 20))).toEqual(['Feb', 'Mar']);
  });
  it('within a month: the first and the last day', () => expect(over(at(1, 3), at(1, 20))).toEqual(['Jan 3', 'Jan 20']));
  it('thins the months of a long stretch', () => expect(over(at(1, 1), at(12, 31)).length).toBeLessThanOrEqual(8));
  it('one moment has one label', () => expect(timeAxis(at(1, 3), at(1, 3), () => 97)).toEqual([{ pct: 97, text: 'Jan 3' }]));
});
