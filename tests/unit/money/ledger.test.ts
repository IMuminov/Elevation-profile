import { describe, expect, it } from 'vitest';
import { LOADS_UI } from '../../../src/config';
import type { Load } from '../../../src/loads/api';
import { groupByWeek } from '../../../src/loads/weeks';
import { moneyOf } from '../../../src/loads/loadView';
import { defaultCosts, kindOf, parseCosts, weeklyFixedTotal, type CostSettings } from '../../../src/money/costs';
import { daysSoFar, fuelSourceOf, ledgerInputs, loadMoney, netOf, weekMoney, type LedgerInputs, type TripFuelIn, type WeekFacts } from '../../../src/money/ledger';

// Part 5 (docs/WEEKS_TRIPS_PLAN.md): a load's fuel is its trip's share of the fill-ups (`fuelOf`), a week's fuel is what
// was bought in it (the work model's facts). No DEF. The cases are the earlier ones on the new basis.
const CUT = LOADS_UI.companyCutPercent / 100;
const load = (id: string, rate: number | null, over: Partial<Load> = {}): Load => ({
  id, rate, miles: { loaded: 200, total: 200 }, pickup: { when: '2026-12-08 08:00' }, delivery: { when: '2026-12-09 17:00' }, ...over,
} as unknown as Load);
const costs = (over: Partial<CostSettings> = {}): CostSettings => ({ ...defaultCosts(), ...over });
const fuel = (usd: number | null, gal: number | null = 0, measuredShare = 0): TripFuelIn => ({ usd, gal, measuredShare, pendingUsd: 0 });
const inputs = (c: CostSettings, f: Record<string, TripFuelIn> = {}, facts?: Partial<WeekFacts>): LedgerInputs =>
  ledgerInputs((id) => f[id] ?? null, c, undefined, facts
    ? { week: () => ({ boughtUsd: 0, betweenFuelUsd: 0, loadedMiles: 0, emptyMiles: 0, pendingUsd: 0, ...facts }), trip: () => null }
    : undefined);

describe('loadMoney', () => {
  it('net (earned) = rate − cut − fuel − tolls, the fuel from the trip', () => {
    const c = costs({ tolls: { a: 20 } });
    const m = loadMoney(load('a', 1800), inputs(c, { a: fuel(400, 100) }));
    expect(m.fuelSource).toBe('estimated');
    expect(m.netUsd).toBeCloseTo(1800 - 1800 * CUT - 400 - 20, 9);
  });
  it('fuel most of whose gallons come from closed fill-up intervals is measured', () => {
    const m = loadMoney(load('a', 1800), inputs(costs(), { a: fuel(350, 90, 1) }));
    expect(m).toMatchObject({ fuelUsd: 350, fuelSource: 'measured', fuelGal: 90, loadedMiles: 200 });
    expect(m.netUsd).toBeCloseTo(1800 - 1800 * CUT - 350, 9);
  });
  it('fuel the fill-ups back only in part is mixed, none of it estimated', () => {
    expect(loadMoney(load('a', 1800), inputs(costs(), { a: fuel(350, 90, 0.3) })).fuelSource).toBe('mixed');
    expect(fuelSourceOf(0)).toBe('estimated');
    expect(fuelSourceOf(0.8)).toBe('measured');
  });
  it('no rate: no net; no fuel yet: no net (never $0 fuel)', () => {
    expect(loadMoney(load('a', null), inputs(costs(), { a: fuel(400, 100) })).netUsd).toBeNull();
    const pending = loadMoney(load('a', 1800), inputs(costs()));
    expect(pending).toMatchObject({ fuelUsd: null, fuelSource: null, netUsd: null, grossUsd: 1800 });
    expect(loadMoney(load('a', 1800), inputs(costs(), { a: fuel(null, 100) })).netUsd).toBeNull();
  });
  it('a negative net stays negative', () => {
    expect(loadMoney(load('a', 500), inputs(costs({ tolls: { a: 100 } }), { a: fuel(600) })).netUsd).toBeCloseTo(500 - 500 * CUT - 600 - 100, 9);
    expect(netOf({ grossUsd: 500, cutUsd: 60, fuelUsd: 600, tollsUsd: 0 })!).toBeLessThan(0);
  });
});

describe('weekMoney (by the paycheck)', () => {
  const loads = [load('a', 1800), load('b', 1000, { miles: { loaded: 100, total: 100 } } as Partial<Load>)];
  const tf = { a: fuel(400), b: fuel(200) };
  // the work model's week: $600 of fuel bought, 300 loaded miles, none empty
  const facts = { boughtUsd: 600, loadedMiles: 300, emptyMiles: 0 };
  const fixed = costs({ fixedWeekly: { truckPayment: 700, insurance: 0, permits: 0, iftaFee: 0, other: 0 }, maintPerMile: 0.1 });
  it('a past week counts all 7 days of fixed costs', () => {
    const w = weekMoney('2026-12-07', loads, inputs(fixed, tf, facts), '2026-12-20');
    expect(w.daysCounted).toBe(7);
    expect(w.fixedUsd).toBe(700);
    expect(w.maintUsd).toBeCloseTo(300 * 0.1, 9);
    expect(w.fuelBoughtUsd).toBe(600);
    expect(w.netPayUsd).toBeCloseTo(2800 - 2800 * CUT - 600 - 700, 9);
    expect(w.netUsd).toBeCloseTo((2800 - 2800 * CUT - 600) - 700 - 30, 9);
  });
  it('the current week on its Monday counts 1 day', () => {
    expect(daysSoFar('2026-12-07', '2026-12-07')).toBe(1);
    const w = weekMoney('2026-12-07', loads, inputs(fixed, tf, facts), '2026-12-07');
    expect(w.fixedUsd).toBeCloseTo(100, 9);
  });
  it('custom weekly rows and the costs added by hand (only those dated inside the week) are taken off', () => {
    const c = costs({
      customWeekly: [{ id: 'x', name: 'Parking', usdPerWeek: 70 }],
      oneOffs: [{ id: 'o1', date: '2026-12-10', name: 'Tyre', usd: 250 }, { id: 'o2', date: '2026-12-14', name: 'Next week', usd: 999 }, { id: 'o3', date: '2026-12-06', name: 'Before', usd: 999 }],
    });
    expect(weeklyFixedTotal(c)).toBe(70);
    const w = weekMoney('2026-12-07', loads, inputs(c, tf, facts), '2026-12-20');
    expect(w.otherCostsUsd).toBe(250);
    expect(w.netUsd).toBeCloseTo((2800 - 2800 * CUT - 600) - 70 - 250, 9);
  });
  it('a negative week net; a pending-fuel load is counted as pending, not as $0 fuel', () => {
    const neg = weekMoney('2026-12-07', [load('a', 500)], inputs(costs({ fixedWeekly: { truckPayment: 2000, insurance: 0, permits: 0, iftaFee: 0, other: 0 } }), { a: fuel(100) }, { boughtUsd: 100 }), '2026-12-20');
    expect(neg.netUsd!).toBeLessThan(0);
    const part = weekMoney('2026-12-07', loads, inputs(costs(), { a: fuel(400) }, facts), '2026-12-20');
    expect(part.pendingFuel).toBe(1);
    expect(part.loadsNetUsd).toBeCloseTo(1800 - 1800 * CUT - 400, 9);
    // the paycheck does not wait for the trip's fuel: it takes off the fuel bought
    expect(part.netUsd).toBeCloseTo(2800 - 2800 * CUT - 600, 9);
  });
  it('no fuel bought and no rate: the net is the paycheck all the same; no rate: counted', () => {
    const w = weekMoney('2026-12-07', [load('a', null), load('b', 900)], inputs(costs()), '2026-12-20');
    expect(w.netUsd).toBeCloseTo(900 - 900 * CUT, 9);
    expect(w.fuelBoughtUsd).toBe(0);
    expect(w.noRate).toBe(1);
    expect(w.work).toBeNull(); // no work model: no work view
  });
  it('per mile: earned = gross after the cut ÷ loaded miles; break-even = all costs but the cut ÷ loaded miles', () => {
    const w = weekMoney('2026-12-07', loads, inputs(fixed, tf, facts), '2026-12-20');
    expect(w.earnedPerMile).toBeCloseTo((2800 - 2800 * CUT) / 300, 9);
    expect(w.breakEvenPerMile).toBeCloseTo((600 + 700 + 30) / 300, 9);
  });
  it('break-even is over all the week\'s loaded miles, its parts kept for combining weeks', () => {
    const l2 = [load('a', 1000), load('b', 1000)];
    const w = weekMoney('2026-12-07', l2, inputs(costs(), { a: fuel(100) }, { boughtUsd: 100, loadedMiles: 400 }), '2026-12-20');
    expect(w.pendingFuel).toBe(1);
    expect(w.breakEvenPerMile).toBeCloseTo(100 / 400, 9);
    expect(w.breakEvenCostsUsd).toBeCloseTo(100, 9);
    expect(w.breakEvenMiles).toBe(400);
    expect(w.miles).toBe(400);
    expect(w.breakEvenCostsUsd! / w.breakEvenMiles).toBeCloseTo(w.breakEvenPerMile!, 9);
  });
  it('the Undated group carries no fixed costs', () => {
    expect(weekMoney(null, loads, inputs(fixed, tf), '2026-12-20').fixedUsd).toBe(0);
  });
  it('the current week: net after refilling takes off the pending fuel; a past week has none', () => {
    const now = weekMoney('2026-12-07', loads, inputs(costs(), tf, { ...facts, pendingUsd: 70 }), '2026-12-09');
    expect(now.netAfterRefillUsd).toBeCloseTo(now.netUsd! - 70, 9);
    expect(weekMoney('2026-12-07', loads, inputs(costs(), tf, facts), '2026-12-20').netAfterRefillUsd).toBeNull();
  });
});

describe('the same load, the same net, in every path', () => {
  it('Loads week, load row figures and the ledger agree (estimated and measured fuel)', () => {
    const l = load('a', 1800);
    const c = costs({ tolls: { a: 30 } });
    for (const f of [fuel(400, 100), fuel(361, 95, 1)]) {
      const inp = inputs(c, { a: f });
      const direct = loadMoney(l, inp).netUsd!;
      const [wk] = groupByWeek([l], Date.parse('2026-12-20T12:00:00Z'), inp);
      expect(wk!.afterFuelUsd).toBeCloseTo(direct, 9);
      expect(weekMoney('2026-12-07', [l], inp, '2026-12-20').loadsNetUsd).toBeCloseTo(direct, 9);
      expect(moneyOf(l, { fuel: new Map(), ledger: inp }).netUsd).toBeCloseTo(direct, 9);
    }
  });
});

describe('typed costs: custom rows and the costs added by hand', () => {
  it('round-trip through parseCosts and drop bad rows', () => {
    const c = parseCosts({ customWeekly: [{ id: 'a', name: 'Parking', usdPerWeek: 50 }, { id: '', name: 'x', usdPerWeek: 1 }, { id: 'b', name: 'n', usdPerWeek: -5 }],
      oneOffs: [{ id: 'o', date: '2026-12-10', name: 'Tyre', usd: 99 }, { id: 'p', date: 'Dec 10', name: 'bad date', usd: 1 }] });
    expect(c.customWeekly).toEqual([{ id: 'a', name: 'Parking', usdPerWeek: 50 }]);
    expect(c.oneOffs).toEqual([{ id: 'o', date: '2026-12-10', name: 'Tyre', usd: 99 }]);
    expect(parseCosts(c)).toEqual(c);
    expect(parseCosts({ tolls: { a: 5 } }).customWeekly).toEqual([]);
  });
});

describe('costs saved by earlier versions (the measured store and DEF are gone)', () => {
  it('a stored DEF price is ignored; a cost keeps its kind, an unknown or absent kind reads as other', () => {
    const c = parseCosts({ defPerGal: 4, maintPerMile: 0.1, oneOffs: [
      { id: 'p', date: '2026-12-10', name: 'Truck stop', usd: 20, kind: 'parking' },
      { id: 'q', date: '2026-12-10', name: 'Odd', usd: 5, kind: 'fuel' },
      { id: 'r', date: '2026-12-10', name: 'Old', usd: 7 },
    ] });
    expect('defPerGal' in c).toBe(false);
    expect(c.maintPerMile).toBe(0.1);
    expect(c.oneOffs.map(kindOf)).toEqual(['parking', 'other', 'other']);
    expect(c.oneOffs[0]).toEqual({ id: 'p', date: '2026-12-10', name: 'Truck stop', usd: 20, kind: 'parking' });
    expect('kind' in c.oneOffs[1]!).toBe(false);
  });
});
