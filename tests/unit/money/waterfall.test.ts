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
  it('loads left out of the net: two honest rows (waiting pay set aside, no-rate costs added back) that add up to the net', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000), load('c', null)], inputs({ tolls: { b: 20, c: 5 } }, { a: { costUsd: 400, gallons: 0 }, c: { costUsd: 50, gallons: 0 } }), '2026-12-20');
    const rows = weekWaterfall(w);
    expect(rows.map((r) => r.id)).toEqual(['gross', 'waiting', 'cut', 'fuel', 'tolls', 'norate', 'net']);
    // b is waiting for fuel: its pay after the cut and its tolls is in the gross row but not in the net
    expect(rows.find((r) => r.id === 'waiting')).toMatchObject({ kind: 'pending', label: 'Waiting for fuel' });
    expect(rows.find((r) => r.id === 'waiting')!.usd).toBeCloseTo(1000 * 0.88 - 20, 6);
    expect(rows.find((r) => r.id === 'waiting')!.note).toBe('1 load waiting for fuel: pay after the cut and tolls, counted once the fuel is known');
    // c has no rate: its fuel and tolls are in the cost rows but not in the net, so they are added back (a negative take-off)
    expect(rows.find((r) => r.id === 'norate')).toMatchObject({ kind: 'pending', label: 'Costs of loads with no rate', note: '1 load with no rate: not in the net until it has a rate' });
    expect(rows.find((r) => r.id === 'norate')!.usd).toBeCloseTo(-(50 + 5), 6);
    expect(rows.some((r) => r.id === 'pending')).toBe(false);
    expect(rows.at(-1)!.label).toBe('Net so far');
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('only a load waiting for fuel: one "Waiting for fuel" row, no no-rate row', () => {
    const w = weekMoney('2026-12-07', [load('a', 1800), load('b', 1000)], inputs({}, { a: { costUsd: 400, gallons: 0 } }), '2026-12-20');
    const rows = weekWaterfall(w);
    expect(rows.filter((r) => r.kind === 'pending').map((r) => r.id)).toEqual(['waiting']);
    expect(rows.find((r) => r.id === 'waiting')!.note).toBe('1 load waiting for fuel: pay after the cut, counted once the fuel is known');
    expect(waterfallSum(rows)).toBeCloseTo(w.netUsd!, 9);
  });
  it('no gross (every load lacks a rate): the costs are still rows, and the net says why it is not known', () => {
    const rows = weekWaterfall(weekMoney('2026-12-07', [load('c', null)], inputs({ tolls: { c: 12 } }, { c: { costUsd: 90, gallons: 0 } }), '2026-12-20'));
    expect(rows.map((r) => r.id)).toEqual(['gross', 'fuel', 'tolls', 'net']);
    expect(rows[0]!.usd).toBe(0);
    expect(rows.at(-1)).toMatchObject({ usd: null, missing: 'pending', note: '1 load with no rate' });
  });
  it('no net yet: the total is pending and no difference row is invented', () => {
    const rows = weekWaterfall(weekMoney('2026-12-07', [load('b', 1000)], inputs({}), '2026-12-20'));
    expect(rows.map((r) => r.id)).toEqual(['gross', 'cut', 'net']);
    expect(rows.at(-1)).toMatchObject({ usd: null, missing: 'pending', note: '1 load waiting for fuel' });
  });
  it('a settled week calls the statement\'s other deductions by their name', () => {
    const w = { grossUsd: 2000, cutUsd: 240, fuelUsd: 200, defUsd: 0, tollsUsd: 16, fixedUsd: 565, truckMileageUsd: 60, maintUsd: 60, oneOffUsd: 0,
      daysCounted: 7, pendingFuel: 0, noRate: 0, netUsd: 859, settlementId: 'ST-1', loads: [] } as unknown as WeekMoney;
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
