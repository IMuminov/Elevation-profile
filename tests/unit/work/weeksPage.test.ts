// Part 6 (docs/WEEKS_TRIPS_PLAN.md §6): the pure parts of the Weeks page and the work service, on the made-up fixture.
// The screens print what these give, so a card, the Trip screen and the week agree (I5).
import { describe, expect, it, vi } from 'vitest';
import { WORK } from '../../../src/config';
import { defaultCosts, type CostSettings } from '../../../src/money/costs';
import { weekWaterfall, waterfallSum } from '../../../src/money/waterfall';
import { buildWork, type WorkInput } from '../../../src/work/model';
import { workMonths } from '../../../src/work/months';
import { createWorkService } from '../../../src/work/service';
import type { WorkModel } from '../../../src/work/types';
import { readCost } from '../../../src/weeks-page/addCostSheet';
import { workRows } from '../../../src/weeks-page/betweenSection';
import { measuredChip, tankLine } from '../../../src/weeks-page/fuelSection';
import { costsInWeek } from '../../../src/weeks-page/otherCosts';
import { momentRows } from '../../../src/weeks-page/phaseBar';
import { calendarWeeks, monthPace } from '../../../src/weeks-page/monthCalendar';
import { silhouettePaths, tripTileText } from '../../../src/weeks-page/tripTiles';
import { runningNet } from '../../../src/weeks-page/weekLine';
import { hourRing, tileTexts } from '../../../src/weeks-page/weekTiles';
import { wallToEpoch } from '../../../src/loads/time';
import { againstAppointment, standsOn } from '../../../src/weeks-page/standsOn';
import { cardText } from '../../../src/weeks-page/tripCard';
import { receiptRows } from '../../../src/weeks-page/tripReceipt';
import { groupTrips, neighborTrip, sortTrips } from '../../../src/weeks-page/tripsList';
import { heroText } from '../../../src/weeks-page/weekHero';
import { weekItems } from '../../../src/weeks-page/weekOrder';
import { changeText, hoursText } from '../../../src/weeks-page/words';
import { costAnswer, madeAnswer } from '../../../src/weeks-page/tripAnswers';
import { timeAnswer } from '../../../src/weeks-page/tripWent';
import { FIXTURE, Z } from './helpers';

const costs = (over: Partial<CostSettings> = {}): CostSettings => ({
  ...defaultCosts(), maintPerMile: 0.05, fixedWeekly: { truckPayment: 500, insurance: 100, permits: 0, iftaFee: 0, other: 0 }, ...over,
});
const input = (over: Partial<WorkInput> = {}): WorkInput => ({
  loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: costs(), estimates: {}, edits: {}, facts: [], enrich: {},
  stops: FIXTURE.stops, now: FIXTURE.now, ...over,
});
const model = (over: Partial<WorkInput> = {}): WorkModel => buildWork(input(over));

describe('words', () => {
  it('hoursText reads minutes, hours and days', () => {
    expect(hoursText(0.4)).toBe('24 min');
    expect(hoursText(18.5)).toBe('18 h 30 min');
    expect(hoursText(5)).toBe('5 h');
    expect(hoursText(34)).toBe('1 d 10 h');
    expect(hoursText(48)).toBe('2 d');
  });
  it('changeText is the change against the mean, or nothing', () => {
    expect(changeText(112, 100, 4)).toBe('+12% vs 4 wks');
    expect(changeText(90, 100, 1)).toBe('−10% vs 1 wk');
    expect(changeText(100.2, 100, 3)).toBe('±0% vs 3 wks');
    expect(changeText(null, 100, 4)).toBeNull();
    expect(changeText(10, 0, 4)).toBeNull();
  });
});

describe('the week screen', () => {
  const m = model();
  it('the hero shows the week\'s net; the waterfall adds up to it; the work view ends on it (I8)', () => {
    for (const w of m.weeks) {
      const t = heroText(w, m.today);
      expect(t.caption).toBe(w.status === 'current' ? 'Net so far' : 'Net');
      const rows = weekWaterfall(w.money);
      if (w.money.netUsd !== null) expect(waterfallSum(rows)).toBeCloseTo(w.money.netUsd, 6);
      const work = workRows(w);
      if (w.work) {
        expect(work.missing).toBeNull();
        expect(w.work.netUsd).toBeCloseTo(w.money.netUsd!, 6);
        expect(work.rows[work.rows.length - 1]!.label).toBe('Net');
      } else expect(work.missing).toBeTruthy();
    }
  });
  it('the status chip names the week: Day N of 7, closed, settled', () => {
    const settled = m.weeks.find((w) => w.status === 'settled')!;
    expect(heroText(settled, m.today).status).toMatch(/^Settled · statement ST-TEST-1$/);
    const current = m.weeks.find((w) => w.status === 'current')!;
    expect(heroText(current, m.today).status).toMatch(/^Day [1-7] of 7$/);
    const closed = m.weeks.find((w) => w.status === 'closed');
    if (closed) expect(heroText(closed, m.today).status).toBe('Closed · not settled');
  });
  it('six tiles, no per-hour figure, `—` when unknown (design B, owner 2026-12-18)', () => {
    const current = m.weeks.find((w) => w.status === 'current')!;
    const tiles = tileTexts(current, 80);
    expect(tiles.map((t) => t.id)).toEqual(['miles', 'fuel', 'perMile', 'gross', 'hours', 'between']);
    expect(tiles.map((t) => t.tone)).toEqual(['sky', 'dark', 'plain', 'plain', 'plain', 'amber']);
    for (const t of tiles) expect(`${t.label} ${t.value} ${t.sub} ${t.foot.join(' ')}`).not.toMatch(/\/h\b|per hour/i);
    const empty = { ...current, rates: { ...current.rates, netPerMile: null } };
    expect(tileTexts(empty, 80)[2]!.value).toBe('—');
  });
  it('the 168-hour ring adds up to the week', () => {
    for (const w of m.weeks) {
      const r = hourRing(w, w.status === 'current' ? 80 : 168);
      if (!r) continue;
      expect(r.driving + r.onSite + r.stopped + r.unrecorded + r.ahead).toBeCloseTo(168, 6);
    }
  });
  it('the running net starts at 0 and ends on the week\'s net', () => {
    for (const w of m.weeks) {
      const start = wallToEpoch(w.key, 0, WORK.weekZone);
      const r = runningNet(w, start, FIXTURE.now);
      if (!r) continue;
      expect(r.points[0]![1]).toBeCloseTo(0, 6);
      expect(r.points[r.points.length - 1]![1]).toBeCloseTo(w.money.netUsd!, 6);
      expect(r.nowH).toBeLessThanOrEqual(168);
    }
  });
  it('the week in order: every trip and gap piece once, newest first, the live one first', () => {
    for (const w of m.weeks) {
      const items = weekItems(w, m);
      expect(items.filter((i) => i.kind === 'trip')).toHaveLength(w.trips.length);
      expect(items.filter((i) => i.kind === 'gap')).toHaveLength(w.between.pieces.length);
      const live = items.findIndex((i) => (i.kind === 'trip' && i.trip.id === m.current?.id) || (i.kind === 'gap' && i.gap?.id === m.openGap?.id && i.gap?.endTs === null));
      const rest = live === 0 ? items.slice(1) : items;
      for (let k = 1; k < rest.length; k++) expect(rest[k - 1]!.at).toBeGreaterThanOrEqual(rest[k]!.at);
    }
  });
  it('the tank line says which way the tank went', () => {
    const w = m.weeks[0]!;
    // with a booked load the fuel planned for it is in the figure: not burned yet
    expect(tankLine({ ...w, money: { ...w.money, tankDeltaUsd: 70 } })).toMatch(/still to be driven, the week burns ≈ \$70 more/);
    const driven = w.trips.filter((t) => t.status !== 'booked');
    expect(tankLine({ ...w, trips: driven, money: { ...w.money, tankDeltaUsd: 70 } })).toMatch(/burned ≈ \$70 more than you bought/);
    expect(tankLine({ ...w, money: { ...w.money, tankDeltaUsd: -40 } })).toMatch(/bought ≈ \$40 more than you burned/);
    expect(tankLine({ ...w, money: { ...w.money, tankDeltaUsd: null } })).toBeNull();
  });
});

describe('the trip card and the Trip screen print the same figures', () => {
  const m = model();
  it('card and answers agree for every trip; the receipt adds up to earned and net', () => {
    for (const t of m.trips) {
      const c = cardText(t, FIXTURE.now);
      expect(timeAnswer(t, FIXTURE.now).value).toBe(c.took ?? '—');
      expect(madeAnswer(t, m.trips).value).toBe(c.earned);
      if (t.fuel.mpg !== null) expect(costAnswer(t, m.trips).parts[0]!.note).toContain(t.fuel.mpg.toFixed(1));
      const r = receiptRows(t, FIXTURE.now);
      if (t.money.earnedUsd !== null) expect(waterfallSum(r.earned)).toBeCloseTo(t.money.earnedUsd, 6);
      if (t.money.netUsd !== null) expect(waterfallSum(r.net)).toBeCloseTo(t.money.netUsd, 6);
    }
  });
  it('estimates carry ≈ and a missing rate shows `—`', () => {
    const t = m.trips.find((x) => x.fuel.gal !== null && x.fuel.measuredShare < 1 && x.money.earnedUsd !== null);
    if (t) expect(cardText(t, FIXTURE.now).earned.startsWith('≈ ')).toBe(true);
    const noRate = model({ loads: FIXTURE.loads.map((l) => ({ ...l, rate: null })), settlements: [] }).trips[0]!;
    expect(cardText(noRate, FIXTURE.now)).toMatchObject({ earned: '—', gross: 'no rate' });
  });
  it('the four moments name their source', () => {
    const t = m.trips.find((x) => x.pickup.arrive?.src === 'board')!;
    expect(momentRows(t)[0]!.value).toMatch(/≈ Appointment$/);
    const tapped = m.trips.find((x) => x.delivery.depart?.src === 'button');
    if (tapped) expect(momentRows(tapped)[3]!.value).toMatch(/Bot$/);
  });
  it('what this stands on names what is missing and how to add it', () => {
    const base = m.trips[0]!;
    const t = { ...base, weight: { cargoLb: { v: 40_000, src: 'assumed' as const, est: true }, grossLb: { v: 75_000, src: 'assumed' as const, est: true } } };
    expect(standsOn(t).some((s) => s.text === 'Weight assumed' && s.fix === 'Tap ⚖️ Weight in the bot')).toBe(true);
  });
  it('arrival against the appointment: early, late, or nothing when the arrival is the appointment', () => {
    expect(againstAppointment({ ts: Z('2026-12-08T13:22:00Z'), src: 'gps' }, Z('2026-12-08T14:00:00Z'))).toBe('38 min early');
    expect(againstAppointment({ ts: Z('2026-12-08T15:12:00Z'), src: 'button' }, Z('2026-12-08T14:00:00Z'))).toBe('1 h 12 min late');
    expect(againstAppointment({ ts: Z('2026-12-08T14:00:00Z'), src: 'board' }, Z('2026-12-08T14:00:00Z'))).toBeNull();
  });
  it('the fuel chip: measured, partly, or an estimate', () => {
    const f = m.trips[0]!.fuel;
    expect(measuredChip({ ...f, gal: 10, measuredShare: 1 }, 2)).toBe('Measured · 2 fill-ups');
    expect(measuredChip({ ...f, gal: 10, measuredShare: 0.82 }, 1)).toBe('82% measured');
    expect(measuredChip({ ...f, gal: 10, measuredShare: 0 }, 0)).toBe('Estimate until the next fill-up');
    expect(measuredChip({ ...f, gal: null }, 0)).toBe('Not known yet');
  });
});

describe('the Trips list', () => {
  const m = model();
  it('newest first under week headers; every dated trip once', () => {
    const groups = groupTrips(m.trips);
    expect(groups.flatMap((g) => g.trips)).toHaveLength(m.trips.filter((t) => t.weekKey).length);
    for (let k = 1; k < groups.length; k++) expect(groups[k - 1]!.key > groups[k]!.key).toBe(true);
  });
  it('a sort ranks by its figure, trips without it last', () => {
    const s = sortTrips(m.trips, 'earned');
    const known = s.filter((t) => t.money.earnedUsd !== null).map((t) => t.money.earnedUsd!);
    expect(known).toEqual([...known].sort((a, b) => b - a));
    expect(s.slice(known.length).every((t) => t.money.earnedUsd === null)).toBe(true);
    expect(sortTrips(m.trips, 'newest').length).toBeLessThanOrEqual(WORK.ui.tripsListMax);
  });
  it('a side swipe turns to the newer trip (right to left) or the older one (left to right)', () => {
    const s = sortTrips(m.trips, 'newest');
    expect(s.length).toBeGreaterThan(2);
    expect(neighborTrip(m.trips, s[1]!.id, 1)?.id).toBe(s[0]!.id);
    expect(neighborTrip(m.trips, s[1]!.id, -1)?.id).toBe(s[2]!.id);
    expect(neighborTrip(m.trips, s[0]!.id, 1)).toBeNull();
    expect(neighborTrip(m.trips, s[s.length - 1]!.id, -1)).toBeNull();
    expect(neighborTrip(m.trips, 'no such trip', 1)).toBeNull();
  });
});

describe('Add a cost (§4.7, R12)', () => {
  it('reads a cost and names it after its kind without a note', () => {
    expect(readCost({ date: '2026-12-08', kind: 'parking', dollars: '$25', note: '' })).toEqual({ ok: true, cost: { date: '2026-12-08', kind: 'parking', usd: 25, name: 'Parking' } });
    expect(readCost({ date: '2026-12-08', kind: 'repair', dollars: '1,200.50', note: ' Tire ' })).toEqual({ ok: true, cost: { date: '2026-12-08', kind: 'repair', usd: 1200.5, name: 'Tire' } });
    expect(readCost({ date: '', kind: 'scale', dollars: '12', note: '' })).toMatchObject({ ok: false, field: 'date' });
    expect(readCost({ date: '2026-12-08', kind: 'scale', dollars: '', note: '' })).toMatchObject({ ok: false, field: 'dollars' });
    expect(readCost({ date: '2026-12-08', kind: 'scale', dollars: 'abc', note: '' })).toMatchObject({ ok: false, field: 'dollars' });
  });
  it('a cost counts in the week of its date, once, and lowers its net by its dollars', () => {
    const base = model();
    const w = base.weeks.find((x) => x.status === 'closed' || x.status === 'settled')!;
    const tuesday = new Date(Date.parse(`${w.key}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const c = costs({ oneOffs: [{ id: 'x1', date: tuesday, name: 'Scale', usd: 12.5, kind: 'scale' }] });
    const after = model({ costs: c });
    const w2 = after.weeks.find((x) => x.key === w.key)!;
    expect(costsInWeek(c, w.key).map((x) => x.id)).toEqual(['x1']);
    expect(w2.money.netUsd! - w.money.netUsd!).toBeCloseTo(-12.5, 6);
    for (const other of after.weeks.filter((x) => x.key !== w.key)) {
      expect(other.money.netUsd).toBeCloseTo(base.weeks.find((x) => x.key === other.key)!.money.netUsd!, 6);
    }
  });
});

describe('Month (§6.5)', () => {
  it('a month\'s trips, miles and net add up over its weeks (split by days)', () => {
    const m = model();
    const months = workMonths(m.weeks);
    expect(months.reduce((t, x) => t + x.trips, 0)).toBe(m.weeks.reduce((t, w) => t + w.trips.length, 0));
    expect(months.reduce((t, x) => t + x.loadedMiles, 0)).toBeCloseTo(m.weeks.reduce((t, w) => t + w.miles.loaded, 0), 6);
    const nets = m.weeks.filter((w) => w.money.netUsd !== null).reduce((t, w) => t + w.money.netUsd!, 0);
    expect(months.reduce((t, x) => t + (x.netUsd ?? 0), 0)).toBeCloseTo(nets, 6);
  });
});

describe('the work service (I5)', () => {
  const src = <T>(v: T) => { let fn: (() => void) | null = null; let val = v; return { get: () => val, subscribe: (f: () => void) => { fn = f; return () => undefined; }, set(next: T) { val = next; fn?.(); } }; };
  it('builds once, rebuilds when a source changes or the model is old, and tells its subscribers', () => {
    let now = FIXTURE.now;
    const loads = src(FIXTURE.loads), costsSrc = src(costs());
    const svc = createWorkService({
      loads, fillups: src(FIXTURE.fillups), costs: costsSrc, settlements: src(FIXTURE.settlements), estimates: src(new Map()), now: () => now,
    });
    const told = vi.fn();
    svc.subscribe(told);
    const a = svc.get();
    expect(svc.get()).toBe(a);
    expect(svc.builds()).toBe(1);
    costsSrc.set(costs({ maintPerMile: 0.2 }));
    expect(told).toHaveBeenCalledTimes(1);
    expect(svc.get()).not.toBe(a);
    expect(svc.builds()).toBe(2);
    now += WORK.service.maxAgeMs;
    svc.get();
    expect(svc.builds()).toBe(3);
    // the same figures as buildWork on the same input
    expect(svc.get().weeks.map((w) => w.money.netUsd)).toEqual(model({ costs: costs({ maintPerMile: 0.2 }), now }).weeks.map((w) => w.money.netUsd));
  });
});

describe('trip tiles, the calendar and the pace (designs B and C, owner 2026-12-18)', () => {
  const m = model();
  it('a trip tile shows no per-hour figure', () => {
    for (const t of m.trips) expect(tripTileText(t, FIXTURE.now).rates).not.toMatch(/\/h\b/);
  });
  it('the terrain silhouette fits its box, or is null without a profile', () => {
    expect(silhouettePaths(null, 100, 40)).toBeNull();
    const p = silhouettePaths({ d: [0, 500, 1000], e: [100, 400, 200], g: [0, 1, -1] } as never, 100, 40);
    expect(p).not.toBeNull();
    const ys = [...p!.line.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((x) => Number(x[2]));
    for (const y of ys) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(40); }
  });
  it('the calendar has every day of the month once, Monday first, with each week\'s net', () => {
    const key = m.today.slice(0, 7);
    const weeks = calendarWeeks(key, m, FIXTURE.now);
    const days = weeks.flatMap((w) => w.days);
    expect(days.length % 7).toBe(0);
    const inMonth = days.filter((d) => d.inMonth).map((d) => d.date);
    expect(new Set(inMonth).size).toBe(inMonth.length);
    expect(inMonth[0]).toBe(`${key}-01`);
    for (const d of days) if (d.date > m.today) expect(d.kind).toBe('ahead');
    expect(days.filter((d) => d.today)).toHaveLength(1);
    for (const w of weeks) { const mw = m.weeks.find((x) => x.key === w.monday); if (mw) expect(w.net).toBe(mw.money.netUsd); }
  });
  it('the pace is the net per day gone times the month\'s days, only in the current month', () => {
    expect(monthPace('2026-12', 1800, '2026-12-18')).toEqual({ day: 18, days: 31, pace: 3100 });
    expect(monthPace('2026-11', 1800, '2026-12-18')).toBeNull();
    expect(monthPace('2026-12', 100, '2026-12-02')!.pace).toBeNull();
  });
});
