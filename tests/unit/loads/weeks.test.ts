import { defaultCosts } from '../../../src/money/costs';
import { ledgerInputs } from '../../../src/money/ledger';
import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { isLive } from '../../../src/loads/live';
import { groupByWeek, mondayOf, weekKeyOf, weekLabel } from '../../../src/loads/weeks';

const NJ = '80 COUNTY RD JERSEY CITY, NJ 07097';
const WI = '2201 E COLLEGE AVE OAK CREEK, WI 53154';
const mk = (id: string, pickup: string | null, delivery: string | null, rate: number | null = 1000, extra: Partial<Load> = {}): Load => ({
  id, loadNo: id, broker: null, rate, weight: null, equipment: null, commodity: null,
  pickup: pickup === null ? null : { when: pickup, address: NJ, zip: null },
  delivery: delivery === null ? null : { when: delivery, address: WI, zip: null },
  miles: { deadhead: null, loaded: 500, total: 500 }, ...extra,
});
// December 2026: Mon 7, Tue 8, Fri 11, Sun 13; the Sat/Sun before are 5 and 6.
const THIS = '2026-12-07';
const LAST = '2026-11-30';

describe('mondayOf', () => {
  it('finds the Monday of any day', () => {
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
    expect(mondayOf('2027-01-01')).toBe('2026-12-28');
  });
});

describe('weekKeyOf (docs/WEEKS_TRIPS_PLAN.md §3.3: the pickup date\'s week)', () => {
  it('Sat→Mon, Sun→Mon and Sat→Tue count in the pickup week', () => {
    expect(weekKeyOf(mk('a', '12-05-2026', '12-07-2026'))).toBe(LAST);
    expect(weekKeyOf(mk('b', '12-06-2026', '12-07-2026'))).toBe(LAST);
    expect(weekKeyOf(mk('c', '12-05-2026', '12-08-2026'))).toBe(LAST);
  });
  it('Mon→Mon, Mon→Tue and Fri→Sun count in their own week', () => {
    expect(weekKeyOf(mk('a', '12-07-2026', '12-07-2026'))).toBe(THIS);
    expect(weekKeyOf(mk('b', '12-07-2026', '12-08-2026'))).toBe(THIS);
    expect(weekKeyOf(mk('c', '12-11-2026', '12-13-2026'))).toBe(THIS);
  });
  it('no pickup date: the delivery date\'s week', () => {
    expect(weekKeyOf(mk('a', null, '12-07-2026'))).toBe(THIS);
    expect(weekKeyOf(mk('b', 'asap', '12-06-2026'))).toBe(LAST);
  });
  it('falls back to none', () => {
    expect(weekKeyOf(mk('a', '12-09-2026', null))).toBe(THIS);
    expect(weekKeyOf(mk('b', 'asap', 'tbd'))).toBeNull();
    expect(weekKeyOf(mk('c', null, null))).toBeNull();
  });
  it('a settled load counts in its pay week', () => {
    expect(weekKeyOf({ ...mk('a', '12-06-2026', '12-07-2026'), settledWeek: THIS })).toBe(THIS);
  });
});

describe('isLive (PLAN §2.2)', () => {
  const l = mk('a', '12-06-2026 08:00', '12-07-2026 18:30'); // NJ pickup 13:00Z, WI delivery Dec 8 00:30Z
  it('is live from pickup until delivery, in each stop\'s own zone', () => {
    expect(isLive(l, Date.UTC(2026, 11, 6, 12, 59))).toBe(false);
    expect(isLive(l, Date.UTC(2026, 11, 6, 13, 0))).toBe(true);
    expect(isLive(l, Date.UTC(2026, 11, 8, 0, 29))).toBe(true);
    expect(isLive(l, Date.UTC(2026, 11, 8, 0, 30))).toBe(false);
  });
  it('a date with no time: from 00:00 of pickup day to 23:59 of delivery day', () => {
    const d = mk('b', '12-06-2026', '12-07-2026');
    expect(isLive(d, Date.UTC(2026, 11, 6, 4, 59))).toBe(false);
    expect(isLive(d, Date.UTC(2026, 11, 6, 5, 0))).toBe(true);
    expect(isLive(d, Date.UTC(2026, 11, 8, 5, 58))).toBe(true);
    expect(isLive(d, Date.UTC(2026, 11, 8, 5, 59))).toBe(false);
  });
  it('is never live with a missing date', () => {
    const now = Date.UTC(2026, 11, 7);
    expect(isLive(mk('c', null, '12-08-2026'), now)).toBe(false);
    expect(isLive(mk('d', '12-06-2026', null), now)).toBe(false);
    expect(isLive(mk('e', 'asap', '12-08-2026'), now)).toBe(false);
  });
});

describe('groupByWeek', () => {
  const now = Date.UTC(2026, 11, 9, 15, 0);
  const loads = [
    mk('sat-mon', '12-05-2026', '12-07-2026', 800),
    mk('tue', '12-08-2026', '12-09-2026', 1200),
    mk('norate', '12-09-2026', '12-10-2026', null),
    mk('live', '12-09-2026 08:00', '12-10-2026 20:00', 2000),
    mk('undated-old', 'asap', null, 500, { addedAt: '2026-12-01T00:00:00Z' }),
    mk('undated-new', null, null, 700, { addedAt: '2026-12-09T00:00:00Z' }),
  ];
  // Part 5: a load's fuel is its trip's (`fuelOf`); the week's fuel is what was bought (none without the work model)
  const inp = (f: Record<string, number | null> = {}, c = defaultCosts()) =>
    ledgerInputs((id) => (id in f ? { usd: f[id]!, gal: 0, measuredShare: 0, pendingUsd: 0 } : null), c);
  const weeks = groupByWeek(loads, now, inp());
  it('lists weeks newest first with Undated last', () => {
    expect(weeks.map((w) => w.key)).toEqual([THIS, LAST, null]);
  });
  it('pins the live load first and flags the week', () => {
    expect(weeks[0]!.loads.map((l) => l.id)).toEqual(['live', 'norate', 'tue']);
    expect(weeks[0]!.hasLive).toBe(true);
    expect(weeks[1]!.hasLive).toBe(false);
  });
  it('totals the gross; a missing rate adds $0 and is counted', () => {
    expect(weeks[0]!.grossUsd).toBe(3200);
    expect(weeks[0]!.noRate).toBe(1);
    expect(weeks[0]!.miles).toBe(1500);
    expect(weeks[1]!.grossUsd).toBe(800);
  });
  it('orders the Undated group by when the bot saved it, newest first', () => {
    expect(weeks[2]!.loads.map((l) => l.id)).toEqual(['undated-new', 'undated-old']);
  });
  it('has no loads\' net until loads have their trip\'s fuel, then subtracts it; the fuel line is what was bought', () => {
    expect(weeks[0]!.fuelUsd).toBe(0); // no work model: nothing bought
    expect(weeks[0]!.afterFuelUsd).toBeNull();
    const w = groupByWeek(loads, now, inp({ tue: 100, live: 250, norate: null }))[0]!;
    expect(w.companyUsd).toBeCloseTo(384);
    expect(w.afterFuelUsd).toBeCloseTo(2466); // 3200 - 12% - 350
  });
  it('the week net is the paycheck\'s (it does not wait for the loads\' fuel), the same net Finance shows', () => {
    expect(weeks[0]!.netUsd).toBeCloseTo(3200 - 384); // nothing bought, no typed costs
    expect(weeks[0]!.pendingFuel).toBe(2); // live and tue have a rate but no fuel yet; norate has no rate
    const w = groupByWeek(loads, now, inp({ tue: 100, live: 250 }))[0]!;
    expect(w.pendingFuel).toBe(0);
    expect(w.netUsd!).toBeCloseTo(3200 - 384);
    const typed = groupByWeek(loads, now, inp({ tue: 100, live: 250 }, { ...defaultCosts(), maintPerMile: 0.1 }))[0]!;
    expect(typed.netUsd!).toBeCloseTo(w.netUsd! - 150); // 1,500 miles × $0.10: the week's costs come off too
  });
  it('is empty for no loads', () => expect(groupByWeek([], now, inp())).toEqual([]));
});

describe('weekLabel', () => {
  it('names the week relative to today and writes the range', () => {
    expect(weekLabel(THIS, THIS)).toEqual({ name: 'This week', range: 'Dec 7 – 13' });
    expect(weekLabel(LAST, THIS)).toEqual({ name: 'Last week', range: 'Nov 30 – Dec 6' });
    expect(weekLabel('2026-11-16', THIS)).toEqual({ name: '3 weeks ago', range: 'Nov 16 – 22' });
    expect(weekLabel('2026-12-14', THIS).name).toBe('Next week');
    expect(weekLabel('2026-12-28', '2026-12-28').range).toBe('Dec 28 – Jan 3');
    expect(weekLabel(null, THIS).name).toBe('Undated');
  });
  it('gives the same names whichever weekday today is (Monday to Sunday)', () => {
    for (let d = 7; d <= 13; d += 1) {
      const today = `2026-12-${String(d).padStart(2, '0')}`;
      expect(weekLabel(THIS, today).name, today).toBe('This week');
      expect(weekLabel(LAST, today).name, today).toBe('Last week');
      expect(weekLabel('2026-11-23', today).name, today).toBe('2 weeks ago');
      expect(weekLabel('2026-12-14', today).name, today).toBe('Next week');
    }
  });
  it('counts weeks across a year end', () => {
    // Week of Mon 2026-12-28 runs to Sun 2027-01-03.
    for (const today of ['2026-12-28', '2026-12-31', '2027-01-01', '2027-01-03']) {
      expect(weekLabel('2026-12-28', today).name, today).toBe('This week');
      expect(weekLabel('2026-12-21', today).name, today).toBe('Last week');
    }
    expect(weekLabel('2026-12-28', '2027-01-04').name).toBe('Last week');
    expect(weekLabel('2026-12-28', '2027-01-10').name).toBe('Last week');
    expect(weekLabel('2027-01-04', '2027-01-03').name).toBe('Next week');
  });
});
