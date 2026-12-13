import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { defaultCosts, type CostSettings } from '../../../src/money/costs';
import { ledgerInputs, loadMoney, weekMoney, type LedgerInputs, type WeekMoney } from '../../../src/money/ledger';
import { loadWaterfall, waterfallSum, weekWaterfall } from '../../../src/money/waterfall';

const load = (id: string, rate: number | null, over: Partial<Load> = {}): Load => ({
  id, rate, miles: { loaded: 200, deadhead: 20, total: 220 }, pickup: { when: '2026-12-08 08:00' }, delivery: { when: '2026-12-09 17:00' }, ...over,
} as unknown as Load);
// Part 5: a trip's fuel comes from `fuelOf`, a week's fuel is what was bought (the work model's facts). No DEF.
const inputs = (c: Partial<CostSettings>, f: Record<string, number | null> = {}, boughtUsd?: number): LedgerInputs =>
  ledgerInputs((id) => (id in f ? { usd: f[id]!, gal: 0, measuredShare: 0, pendingUsd: 0 } : null), { ...defaultCosts(), ...c }, undefined,
    boughtUsd === undefined ? undefined : { week: () => ({ boughtUsd, betweenFuelUsd: 0, loadedMiles: 400, emptyMiles: 40, pendingUsd: 0 }), trip: () => null });
const fixed = { fixedWeekly: { truckPayment: 700, insurance: 0, permits: 0, iftaFee: 0, other: 0 }, maintPerMile: 0.1,
  tolls: { a: 15 }, oneOffs: [{ id: 'o', date: '2026-12-09', name: 'Tire', usd: 82 }] };

describe('weekWaterfall (by the paycheck)', () => {
  it('lists every non-zero cost in dollars and adds up to the net', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000)], inputs(fixed, { a: 400, b: 200 }, 600), '2026-12-09');
    const rows = weekWaterfall(w);
    expect(rows.map((r) => r.id)).toEqual(['gross', 'cut', 'fuel', 'tolls', 'fixed', 'maint', 'oneoff', 'net']);
    expect(rows.find((r) => r.id === 'fixed')).toMatchObject({ usd: 300, note: '3 of 7 days' });
    expect(rows.find((r) => r.id === 'fuel')).toMatchObject({ label: 'Fuel bought', usd: 600 });
    expect(rows.find((r) => r.id === 'maint')!.usd).toBeCloseTo(44, 9); // (400 loaded + 40 empty) × $0.10
    expect(rows.at(-1)).toMatchObject({ label: 'Net', usd: w.netUsd });
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('loads waiting for fuel or a rate leave no difference rows: the paycheck adds up; no rate says "Net so far"', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000), load('c', null)], inputs({ tolls: { b: 20, c: 5 } }, { a: 400, c: 50 }, 450), '2026-12-20');
    const rows = weekWaterfall(w);
    expect(rows.map((r) => r.id)).toEqual(['gross', 'cut', 'fuel', 'tolls', 'net']);
    expect(rows.find((r) => r.id === 'tolls')!.usd).toBe(25); // c's tolls are paid all the same
    expect(rows.at(-1)).toMatchObject({ label: 'Net so far', note: '1 load with no rate' });
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('only a load waiting for fuel: no pending row, the net is final', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000)], inputs({}, { a: 400 }, 400), '2026-12-20');
    const rows = weekWaterfall(w);
    expect(rows.filter((r) => r.kind === 'pending')).toEqual([]);
    expect(rows.at(-1)!.label).toBe('Net');
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('no gross (every load lacks a rate): the costs are still rows, and the net is what they leave', () => {
    const w = weekMoney('2026-12-07', [load('c', null)], inputs({ tolls: { c: 12 } }, { c: 90 }, 90), '2026-12-20');
    const rows = weekWaterfall(w);
    expect(rows.map((r) => r.id)).toEqual(['gross', 'fuel', 'tolls', 'net']);
    expect(rows[0]!.usd).toBe(0);
    expect(rows.at(-1)).toMatchObject({ usd: -102, note: '1 load with no rate' });
  });
  it('no net (a figure the ledger could not give): the total is pending and no difference row is invented', () => {
    const w = { ...weekMoney('2026-12-07', [load('b', 1000)], inputs({}), '2026-12-20'), netUsd: null };
    const rows = weekWaterfall(w);
    expect(rows.map((r) => r.id)).toEqual(['gross', 'cut', 'net']);
    expect(rows.at(-1)).toMatchObject({ usd: null, missing: 'pending' });
  });
  it('a settled week calls the statement\'s other deductions the carrier\'s', () => {
    const w = { grossUsd: 2000, cutUsd: 240, fuelBoughtUsd: 200, tollsUsd: 16, fixedUsd: 565, truckMileageUsd: 60, maintUsd: 60, otherCostsUsd: 0,
      daysCounted: 7, pendingFuel: 0, noRate: 0, netUsd: 859, settlementId: 'ST-1', loads: [] } as unknown as WeekMoney;
    const rows = weekWaterfall(w);
    expect(rows.find((r) => r.id === 'fixed')).toMatchObject({ label: 'Carrier deductions', note: 'from the statement' });
    expect(rows.some((r) => r.id === 'pending')).toBe(false);
    expect(waterfallSum(rows)).toBeCloseTo(859, 9);
  });
});

describe('loadWaterfall', () => {
  it('gross − company − fuel − tolls = net (no DEF)', () => {
    const m = loadMoney(load('a', 1800), inputs(fixed, { a: 400 }));
    const rows = loadWaterfall(m, 'Company 12%');
    expect(rows.map((r) => r.label)).toEqual(['Gross', 'Company 12%', 'Fuel', 'Tolls', 'Net']);
    expect(waterfallSum(rows)).toBeCloseTo(m.netUsd!, 9);
  });
  it('fuel pending: fuel and net say so; no rate: dashes', () => {
    const pending = loadWaterfall(loadMoney(load('a', 1800), inputs({})));
    expect(pending.find((r) => r.id === 'fuel')).toMatchObject({ usd: null, missing: 'pending' });
    expect(pending.at(-1)).toMatchObject({ usd: null, missing: 'pending' });
    expect(loadWaterfall(loadMoney(load('a', null), inputs({}))).at(-1)!.missing).toBe('—');
  });
});
