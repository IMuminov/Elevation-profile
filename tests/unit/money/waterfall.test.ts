import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { defaultCosts, type CostSettings } from '../../../src/money/costs';
import { ledgerInputs, loadMoney, weekMoney, type LedgerInputs, type WeekMoney } from '../../../src/money/ledger';
import { loadWaterfall, waterfallSum, weekWaterfall } from '../../../src/money/waterfall';

const load = (id: string, rate: number | null, over: Partial<Load> = {}): Load => ({
  id, rate, miles: { loaded: 200, deadhead: 20, total: 220 }, pickup: { when: '2026-12-08 08:00' }, delivery: { when: '2026-12-09 17:00' }, ...over,
} as unknown as Load);
const inputs = (c: Partial<CostSettings>, est: Record<string, { costUsd: number | null; gallons?: number }> = {}): LedgerInputs =>
  ledgerInputs(new Map(Object.entries(est)), { ...defaultCosts(), ...c });
const fixed = { fixedWeekly: { truckPayment: 700, insurance: 0, permits: 0, iftaFee: 0, other: 0 }, maintPerMile: 0.1, defPerGal: 4,
  tolls: { a: 15 }, oneOffs: [{ id: 'o', date: '2026-12-09', name: 'Tire', usd: 82 }] };

describe('weekWaterfall', () => {
  it('lists every non-zero cost in dollars and adds up to the net', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000)], inputs(fixed, { a: { costUsd: 400, gallons: 100 }, b: { costUsd: 200, gallons: 50 } }), '2026-12-09');
    const rows = weekWaterfall(w);
    expect(rows.map((r) => r.id)).toEqual(['gross', 'cut', 'fuel', 'tolls', 'fixed', 'maint', 'oneoff', 'net']);
    expect(rows.find((r) => r.id === 'fixed')).toMatchObject({ usd: 300, note: '3 of 7 days' });
    expect(rows.at(-1)).toMatchObject({ label: 'Net', usd: w.netUsd });
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('a load waiting for fuel: one "Not in the net yet" row makes the rows add up to the net so far', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000), load('c', null)], inputs({}, { a: { costUsd: 400, gallons: 0 }, c: { costUsd: 50, gallons: 0 } }), '2026-12-20');
    const rows = weekWaterfall(w);
    const pending = rows.find((r) => r.id === 'pending')!;
    // b's gross after the company's cut is left out (+), c's fuel is in the costs but c has no net (−)
    expect(pending.usd).toBeCloseTo(1000 * 0.88 - 50, 6);
    expect(pending.note).toBe('1 load waiting for fuel · 1 load with no rate');
    expect(rows.at(-1)!.label).toBe('Net so far');
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('no net yet: the total is pending and no difference row is invented', () => {
    const rows = weekWaterfall(weekMoney('2026-12-07', [load('b', 1000)], inputs({}), '2026-12-20'));
    expect(rows.map((r) => r.id)).toEqual(['gross', 'cut', 'net']);
    expect(rows.at(-1)).toMatchObject({ usd: null, missing: 'pending', note: '1 load waiting for fuel' });
  });
  it('a settled week calls the statement\'s other deductions by their name', () => {
    const w = { grossUsd: 2000, cutUsd: 240, fuelUsd: 200, defUsd: 0, tollsUsd: 16, fixedUsd: 565, truckMileageUsd: 60, maintUsd: 60, oneOffUsd: 0,
      daysCounted: 7, pendingFuel: 0, noRate: 0, netUsd: 859, settlementId: 'ST-1' } as WeekMoney;
    const rows = weekWaterfall(w);
    expect(rows.find((r) => r.id === 'fixed')).toMatchObject({ label: 'Other deductions', note: 'from the statement' });
    expect(rows.some((r) => r.id === 'pending')).toBe(false);
    expect(waterfallSum(rows)).toBeCloseTo(859, 9);
  });
});

describe('loadWaterfall', () => {
  it('gross − company − fuel − DEF − tolls = net', () => {
    const m = loadMoney(load('a', 1800), inputs(fixed, { a: { costUsd: 400, gallons: 100 } }));
    const rows = loadWaterfall(m, 'Company 12%');
    expect(rows.map((r) => r.label)).toEqual(['Gross', 'Company 12%', 'Fuel', 'DEF', 'Tolls', 'Net']);
    expect(waterfallSum(rows)).toBeCloseTo(m.netUsd!, 9);
  });
  it('fuel pending: fuel and net say so; no rate: dashes', () => {
    const pending = loadWaterfall(loadMoney(load('a', 1800), inputs({})));
    expect(pending.find((r) => r.id === 'fuel')).toMatchObject({ usd: null, missing: 'pending' });
    expect(pending.at(-1)).toMatchObject({ usd: null, missing: 'pending' });
    expect(loadWaterfall(loadMoney(load('a', null), inputs({}))).at(-1)!.missing).toBe('—');
  });
});
