import { describe, expect, it } from 'vitest';
import { LOADS_UI, TRIP } from '../../../src/config';
import type { Load } from '../../../src/loads/api';
import { groupByWeek } from '../../../src/loads/weeks';
import { moneyOf } from '../../../src/loads/loadView';
import { defaultCosts, parseCosts, weeklyFixedTotal, type CostSettings } from '../../../src/money/costs';
import { daysSoFar, ledgerInputs, loadMoney, netOf, weekMoney, type LedgerInputs } from '../../../src/money/ledger';
import { createMeasuredStore, type MeasuredLoad } from '../../../src/money/measured';

const CUT = LOADS_UI.companyCutPercent / 100;
const load = (id: string, rate: number | null, over: Partial<Load> = {}): Load => ({
  id, rate, miles: { loaded: 200, total: 200 }, pickup: { when: '2026-12-08 08:00' }, delivery: { when: '2026-12-09 17:00' }, ...over,
} as unknown as Load);
const costs = (over: Partial<CostSettings> = {}): CostSettings => ({ ...defaultCosts(), ...over });
const inputs = (c: CostSettings, est: Record<string, { costUsd: number | null; gallons?: number }> = {}, m: Record<string, MeasuredLoad> = {}): LedgerInputs =>
  ledgerInputs(new Map(Object.entries(est)), c, (id) => m[id] ?? null);

describe('loadMoney', () => {
  it('net = rate − cut − fuel − DEF − tolls, from the saved estimate', () => {
    const c = costs({ defPerGal: 4, tolls: { a: 20 } });
    const m = loadMoney(load('a', 1800), inputs(c, { a: { costUsd: 400, gallons: 100 } }));
    expect(m.fuelSource).toBe('estimated');
    expect(m.defUsd).toBeCloseTo(100 * TRIP.costs.defShareOfDiesel * 4, 9);
    expect(m.netUsd).toBeCloseTo(1800 - 1800 * CUT - 400 - m.defUsd! - 20, 9);
  });
  it('measured fuel and DEF win over the estimate', () => {
    const meas = { a: { fuelGal: 90, fuelUsd: 350, defUsd: 12, loadedMiles: 180, measuredShare: 1 } };
    const m = loadMoney(load('a', 1800), inputs(costs(), { a: { costUsd: 400, gallons: 100 } }, meas));
    expect(m).toMatchObject({ fuelUsd: 350, fuelSource: 'measured', defUsd: 12, loadedMiles: 180 });
    expect(m.netUsd).toBeCloseTo(1800 - 1800 * CUT - 350 - 12, 9);
  });
  it('fuel the fill-ups do not back (mostly the model on the track) is shown as modelled, not measured', () => {
    const meas = { a: { fuelGal: 90, fuelUsd: 350, defUsd: 12, loadedMiles: 180, measuredShare: 0.3 } };
    const m = loadMoney(load('a', 1800), inputs(costs(), { a: { costUsd: 400, gallons: 100 } }, meas));
    expect(m).toMatchObject({ fuelUsd: 350, fuelSource: 'modelled' });
  });
  it('no rate: no net; no fuel yet: no net (never $0 fuel)', () => {
    expect(loadMoney(load('a', null), inputs(costs(), { a: { costUsd: 400, gallons: 100 } })).netUsd).toBeNull();
    const pending = loadMoney(load('a', 1800), inputs(costs()));
    expect(pending).toMatchObject({ fuelUsd: null, fuelSource: null, netUsd: null, grossUsd: 1800 });
    expect(loadMoney(load('a', 1800), inputs(costs(), { a: { costUsd: null } })).netUsd).toBeNull();
  });
  it('a negative net stays negative', () => {
    expect(loadMoney(load('a', 500), inputs(costs({ tolls: { a: 100 } }), { a: { costUsd: 600, gallons: 0 } })).netUsd).toBeCloseTo(500 - 500 * CUT - 600 - 100, 9);
    expect(netOf({ rate: 500, fuelUsd: 600, defUsd: 0, tollsUsd: 0 })!).toBeLessThan(0);
  });
});

describe('weekMoney', () => {
  const loads = [load('a', 1800), load('b', 1000, { miles: { loaded: 100, total: 100 } } as Partial<Load>)];
  const est = { a: { costUsd: 400, gallons: 0 }, b: { costUsd: 200, gallons: 0 } };
  const fixed = costs({ fixedWeekly: { truckPayment: 700, insurance: 0, permits: 0, iftaFee: 0, other: 0 }, maintPerMile: 0.1 });
  it('a past week counts all 7 days of fixed costs', () => {
    const w = weekMoney('2026-12-07', loads, inputs(fixed, est), '2026-12-20');
    expect(w.daysCounted).toBe(7);
    expect(w.fixedUsd).toBe(700);
    expect(w.maintUsd).toBeCloseTo(300 * 0.1, 9);
    expect(w.netUsd).toBeCloseTo((2800 - 2800 * CUT - 600) - 700 - 30, 9);
  });
  it('the current week on its Monday counts 1 day', () => {
    expect(daysSoFar('2026-12-07', '2026-12-07')).toBe(1);
    const w = weekMoney('2026-12-07', loads, inputs(fixed, est), '2026-12-07');
    expect(w.fixedUsd).toBeCloseTo(100, 9);
  });
  it('custom weekly rows and one-off expenses (only those dated inside the week) are taken off', () => {
    const c = costs({
      customWeekly: [{ id: 'x', name: 'Parking', usdPerWeek: 70 }],
      oneOffs: [{ id: 'o1', date: '2026-12-10', name: 'Tyre', usd: 250 }, { id: 'o2', date: '2026-12-14', name: 'Next week', usd: 999 }, { id: 'o3', date: '2026-12-06', name: 'Before', usd: 999 }],
    });
    expect(weeklyFixedTotal(c)).toBe(70);
    const w = weekMoney('2026-12-07', loads, inputs(c, est), '2026-12-20');
    expect(w.oneOffUsd).toBe(250);
    expect(w.netUsd).toBeCloseTo((2800 - 2800 * CUT - 600) - 70 - 250, 9);
  });
  it('a negative week net; a pending-fuel load is counted as pending, not as $0 fuel', () => {
    const neg = weekMoney('2026-12-07', [load('a', 500)], inputs(costs({ fixedWeekly: { truckPayment: 2000, insurance: 0, permits: 0, iftaFee: 0, other: 0 } }), { a: { costUsd: 100, gallons: 0 } }), '2026-12-20');
    expect(neg.netUsd!).toBeLessThan(0);
    const part = weekMoney('2026-12-07', loads, inputs(costs(), { a: { costUsd: 400, gallons: 0 } }), '2026-12-20');
    expect(part.pendingFuel).toBe(1);
    expect(part.loadsNetUsd).toBeCloseTo(1800 - 1800 * CUT - 400, 9);
  });
  it('no fuel anywhere: no net, no break-even; no rate: counted', () => {
    const w = weekMoney('2026-12-07', [load('a', null), load('b', 900)], inputs(costs()), '2026-12-20');
    expect(w.netUsd).toBeNull();
    expect(w.breakEvenPerMile).toBeNull();
    expect(w.noRate).toBe(1);
  });
  it('per mile: earned = gross after the cut ÷ loaded miles; break-even = all costs but the cut ÷ loaded miles', () => {
    const w = weekMoney('2026-12-07', loads, inputs(fixed, est), '2026-12-20');
    expect(w.earnedPerMile).toBeCloseTo((2800 - 2800 * CUT) / 300, 9);
    expect(w.breakEvenPerMile).toBeCloseTo((600 + 700 + 30) / 300, 9);
  });
  it('break-even leaves out the miles of a load that is waiting for fuel', () => {
    const l2 = [load('a', 1000), load('b', 1000)];
    const w = weekMoney('2026-12-07', l2, inputs(costs(), { a: { costUsd: 100, gallons: 0 } }), '2026-12-20');
    expect(w.pendingFuel).toBe(1);
    expect(w.breakEvenPerMile).toBeCloseTo(100 / 200, 9); // 200 loaded miles with fuel, not 400
    // its parts, for combining weeks (Money → Month): the costs and the miles with fuel, while `miles` holds all 400
    expect(w.breakEvenCostsUsd).toBeCloseTo(100, 9);
    expect(w.breakEvenMiles).toBe(200);
    expect(w.miles).toBe(400);
    expect(w.breakEvenCostsUsd! / w.breakEvenMiles).toBeCloseTo(w.breakEvenPerMile!, 9);
  });
  it('the Undated group carries no fixed costs', () => {
    expect(weekMoney(null, loads, inputs(fixed, est), '2026-12-20').fixedUsd).toBe(0);
  });
});

describe('the same load, the same net, in every path', () => {
  it('Loads week, load row figures and the ledger agree (with and without measured fuel)', () => {
    const l = load('a', 1800);
    const c = costs({ defPerGal: 4, tolls: { a: 30 } });
    for (const meas of [{} as Record<string, MeasuredLoad>, { a: { fuelGal: 95, fuelUsd: 361, defUsd: 11.4, loadedMiles: 190, measuredShare: 1 } }]) {
      const inp = inputs(c, { a: { costUsd: 400, gallons: 100 } }, meas);
      const direct = loadMoney(l, inp).netUsd!;
      const [wk] = groupByWeek([l], new Map([['a', { costUsd: 400, gallons: 100 }]]), Date.parse('2026-12-20T12:00:00Z'), inp);
      expect(wk!.afterFuelUsd).toBeCloseTo(direct, 9);
      expect(weekMoney('2026-12-07', [l], inp, '2026-12-20').loadsNetUsd).toBeCloseTo(direct, 9);
      expect(moneyOf(l, { fuel: new Map([['a', { costUsd: 400, gallons: 100 }]]), ledger: inp }).netUsd).toBeCloseTo(direct, 9);
    }
  });
});

describe('typed costs: custom rows and one-offs', () => {
  it('round-trip through parseCosts and drop bad rows', () => {
    const c = parseCosts({ customWeekly: [{ id: 'a', name: 'Parking', usdPerWeek: 50 }, { id: '', name: 'x', usdPerWeek: 1 }, { id: 'b', name: 'n', usdPerWeek: -5 }],
      oneOffs: [{ id: 'o', date: '2026-12-10', name: 'Tyre', usd: 99 }, { id: 'p', date: 'Dec 10', name: 'bad date', usd: 1 }] });
    expect(c.customWeekly).toEqual([{ id: 'a', name: 'Parking', usdPerWeek: 50 }]);
    expect(c.oneOffs).toEqual([{ id: 'o', date: '2026-12-10', name: 'Tyre', usd: 99 }]);
    expect(parseCosts(c)).toEqual(c);
    expect(parseCosts({ tolls: { a: 5 } }).customWeekly).toEqual([]);
  });
});

describe('measured store', () => {
  const mem = () => { const d = new Map<string, string>(); return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => { d.set(k, v); }, removeItem: (k: string) => { d.delete(k); } }; };
  it('saves, reloads, ignores unchanged writes, removes on null, rejects junk', () => {
    const st = mem();
    const a = createMeasuredStore(st);
    const v = { fuelGal: 10, fuelUsd: 35, defUsd: 1, loadedMiles: 60, measuredShare: 1 };
    let n = 0; a.subscribe(() => { n++; });
    expect(a.update({ L1: v })).toBe(true);
    expect(a.update({ L1: { ...v } })).toBe(false);
    expect(n).toBe(1);
    expect(createMeasuredStore(st).get('L1')).toEqual(v);
    a.update({ L1: null });
    expect(createMeasuredStore(st).get('L1')).toBeNull();
    st.setItem('ep:money-measured', JSON.stringify({ X: { fuelGal: 'a' } }));
    expect(createMeasuredStore(st).get('X')).toBeNull();
  });
});
