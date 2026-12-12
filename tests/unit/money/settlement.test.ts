// Synthetic statements only: real settlements live on the bot, never in this repo.
import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import type { Fillup } from '../../../src/fuel/fillups';
import { defaultCosts } from '../../../src/money/costs';
import { costsFromSettlement, reconcile } from '../../../src/money/reconcile';
import { parseSettlements, type Settlement } from '../../../src/money/settlement';
import { buildModel } from '../../../src/finance-page/model';
import { applySettledFuel, applySettledLoads, settledLookup } from '../../../src/money/settled';
import { ledgerInputs, loadMoney, weekMoney } from '../../../src/money/ledger';

const RAW = {
  id: 'ST-1', statementDate: '2026-01-13', periodStart: '2026-01-05', periodEnd: '2026-01-11', checkDate: '2026-01-15', tariffPercent: 88,
  earningsUsd: 1760, advancesUsd: 0, reimbursementsUsd: 0, otherPayUsd: 0, deductionsUsd: 841, netPayUsd: 919,
  loads: [
    { loadNo: 'A1', from: 'X, NJ', to: 'Y, IN', pickupDate: '2026-01-06', grossUsd: 1000, emptyMiles: 50, paidUsd: 880 },
    { loadNo: 'B2', from: 'Y, IN', to: 'X, NJ', pickupDate: '2026-01-11', grossUsd: 1000, emptyMiles: 0, paidUsd: 880 },
  ],
  deductions: [
    { type: 'Insurance', description: 'Insurance', kind: 'insurance', usd: 100 },
    { type: 'Ifta', description: 'IFTA', kind: 'ifta', usd: 10 },
    { type: 'Other', description: 'Prepass', kind: 'fee', usd: 5 },
    { type: 'Security Deposit', description: '', kind: 'deposit', usd: 50 },
    { type: 'Truck Rental', description: 'Leasing', kind: 'rental', usd: 400, from: '2026-01-08', to: '2026-01-11' },
    { type: 'Truck Mileage', description: 'Truck mileage', kind: 'mileage', usd: 60 },
    { type: 'Fuel', description: 'Fuel', kind: 'fuel', usd: 200 },
    { type: 'Toll', description: 'Toll', kind: 'toll', usd: 16 },
    { type: 'Weird', usd: 'x' },
  ],
  fuel: [{ date: '2026-01-07', city: 'H', state: 'OH', gallons: 50, retailUsd: 250, invoiceUsd: 200 }],
  tolls: [{ date: '2026-01-06', plaza: 'P1', usd: 6, loadNo: 'A1' }, { date: '2026-01-11', plaza: 'P2', usd: 10, loadNo: 'B2' }],
};

const us = (iso: string): string => `${iso.slice(5, 7)}-${iso.slice(8, 10)}-${iso.slice(0, 4)}`;
const load = (id: string, loadNo: string, rate: number | null, del: string, pick: string): Load => ({
  id, loadNo, rate, broker: null, weight: null, equipment: null, commodity: null,
  miles: { deadhead: 40, loaded: 700, total: 740 }, pickup: { when: `${us(pick)} 08:00`, address: null, zip: null }, delivery: { when: `${us(del)} 17:00`, address: null, zip: null },
});
const fill = (id: string, when: string, gallons: number, totalUsd: number): Fillup => ({
  id, when, gallons, totalUsd, pricePerGal: totalUsd / gallons, retailPerGal: null, receiptNo: null, odometer: null, whenIsNow: false,
  location: { lat: null, lng: null, label: null }, addedAt: when,
});

describe('parseSettlements', () => {
  it('reads a statement and drops what it cannot read', () => {
    const [s] = parseSettlements([RAW, { id: 'bad' }, null, 'x']);
    expect(s).toBeDefined();
    expect(s!.loads).toHaveLength(2);
    expect(s!.deductions).toHaveLength(8);
    expect(s!.deductions.find((d) => d.kind === 'rental')).toMatchObject({ from: '2026-01-08', to: '2026-01-11' });
    expect(s!.tolls[0]!.loadNo).toBe('A1');
    expect(parseSettlements('nope')).toEqual([]);
  });
  it('newest first', () => {
    const later = { ...RAW, id: 'ST-2', periodStart: '2026-01-12', periodEnd: '2026-01-18' };
    expect(parseSettlements([RAW, later]).map((s) => s.id)).toEqual(['ST-2', 'ST-1']);
  });
});

describe('reconcile', () => {
  const s = parseSettlements([RAW])[0] as Settlement;
  it('lists where the typed figures differ from the statement', () => {
    const typed = [
      load('a', 'a1', 1000, '2026-01-07', '2026-01-06'), // load numbers match case-insensitively
      load('b', 'B2', 950, '2026-01-13', '2026-01-11'), // delivered the next Tuesday; typed rate differs
      load('c', 'C3', 500, '2026-01-09', '2026-01-08'), // not on the statement
    ];
    const loads = applySettledLoads(typed, [s]);
    const fills = applySettledFuel([fill('f1', '2026-01-07T10:00', 50.4, 190)], [s]);
    const r = reconcile(s, loads, fills, { ...defaultCosts(), tolls: { a: 6 } }, [loads[0]!, loads[1]!, loads[2]!]);
    expect(r.loads.map((c) => [c.load?.id, c.grossDiffUsd, c.sameWeek, c.tollsUsd])).toEqual([['a', 0, true, 6], ['b', -50, false, 10]]);
    expect(r.loads[1]!.appWeek).toBe('2026-01-12');
    expect(r.extra.map((l) => l.id)).toEqual(['c']);
    expect(r.fuel).toMatchObject({ billedUsd: 200, missing: [], priceDiffs: [{ date: '2026-01-07', billedUsd: 200, appUsd: 190 }] });
    expect([r.tollsUsd, r.appTollsUsd]).toEqual([16, 6]);
    expect(r.cutPercent.statement).toBe(12);
    expect(r.otherDeductionsUsd).toBe(625);
  });
  it('a billed transaction nobody typed is reported as added', () => {
    const r = reconcile(s, [], applySettledFuel([fill('f1', '2026-01-08', 50, 200)], [s]), defaultCosts());
    expect(r.fuel.missing.map((t) => t.date)).toEqual(['2026-01-07']);
    expect(r.loads.every((c) => c.load === null)).toBe(true);
  });
});

describe('costsFromSettlement', () => {
  const s = parseSettlements([RAW])[0] as Settlement;
  let n = 0;
  const id = (): string => `id${++n}`;
  it('weekly estimates for unsettled weeks: fixed rows, a part-week rental scaled to 7 days, named rows; a second run repeats nothing', () => {
    const start = { ...defaultCosts(), customWeekly: [{ id: 'k', name: 'PREPASS', usdPerWeek: 1 }], tolls: { a: 99 } };
    const c = costsFromSettlement(s, start, id);
    expect(c.fixedWeekly).toMatchObject({ insurance: 100, iftaFee: 10, truckPayment: 700 });
    expect(c.customWeekly).toEqual([{ id: 'k', name: 'PREPASS', usdPerWeek: 5 }, { id: 'id1', name: 'Security Deposit', usdPerWeek: 50 }, { id: 'id2', name: 'Truck mileage', usdPerWeek: 60 }]);
    expect(c.oneOffs).toEqual([]);
    expect(c.tolls).toEqual({ a: 99 }); // tolls differ by load: not copied
    expect(costsFromSettlement(s, c, id)).toEqual(c);
  });
});

describe('the statement supersedes what was typed', () => {
  const s = parseSettlements([RAW])[0] as Settlement;
  const typed = [load('a', 'A1', 900, '2026-01-07', '2026-01-06'), load('b', 'B2', 1000, '2026-01-13', '2026-01-11'), load('c', 'C3', 500, '2026-01-08', '2026-01-07')];
  it('loads take the settled rate and the pay week; the typed rate is kept beside it', () => {
    const l = applySettledLoads(typed, [s]);
    expect(l.map((x) => [x.rate, x.typedRate, x.settledWeek ?? null])).toEqual([[1000, 900, '2026-01-05'], [1000, 1000, '2026-01-05'], [500, undefined, null]]);
    expect(applySettledLoads(l, [s])).toEqual(l); // twice = once
    expect(typed[0]!.rate).toBe(900); // input untouched
  });
  it('fill-ups take the billed figures; a billed one nobody typed is added with the bot\'s id', () => {
    const f = applySettledFuel([fill('f1', '2026-01-07T10:00', 50.4, 190)], [s]);
    expect(f[0]).toMatchObject({ id: 'f1', gallons: 50, totalUsd: 200, pricePerGal: 4, retailPerGal: 5, settlement: 'ST-1', typedTotalUsd: 190 });
    expect(applySettledFuel(f, [s])).toEqual(f);
    const added = applySettledFuel([], [s]);
    expect(added.map((x) => [x.id, x.totalUsd])).toEqual([['S1-20260107', 200]]);
    expect(applySettledFuel(added, [s])).toHaveLength(1); // the bot's copy (same id) replaces it, never both
  });
  it('the ledger uses the statement for a settled week: typed weekly costs and tolls do not count; DEF, maintenance and one-offs do', () => {
    const loads = applySettledLoads(typed, [s]);
    const costs = { ...defaultCosts(), fixedWeekly: { ...defaultCosts().fixedWeekly, insurance: 999 }, tolls: { a: 50 }, defPerGal: 0, maintPerMile: 0.1,
      oneOffs: [{ id: 'o1', date: '2026-01-09', name: 'Lumper', usd: 30 }, { id: 'o2', date: '2026-01-11', name: 'Truck mileage (ST-1)', usd: 60 }] };
    const inp = ledgerInputs(new Map([['c', { costUsd: 100, gallons: 25 }]]), costs, () => null, settledLookup([s], loads));
    const a = loadMoney(loads[0]!, inp);
    expect(a).toMatchObject({ grossUsd: 1000, cutUsd: 120, tollsUsd: 6, fuelSource: 'statement', settlementId: 'ST-1' });
    expect(a.fuelUsd).toBe(100); // the billed $200 shared by miles between A1 and B2 (same miles)
    const w = weekMoney('2026-01-05', loads, inp, '2026-01-20');
    const miles = 700 * 3; // bar miles: the loaded miles
    // net pay $919 − maintenance − the lumper; C3 (not on the statement) adds its own net: 500 − 12% − 100 − 0 DEF
    expect(w.netUsd).toBeCloseTo(919 - miles * 0.1 - 30 + (500 - 60 - 100), 6);
    expect(w).toMatchObject({ grossUsd: 2500, fixedUsd: 625, oneOffUsd: 30, settlementId: 'ST-1' });
    expect(w.fuelUsd).toBe(300);
    expect(w.tollsUsd).toBe(16);
    // a week with no statement still uses the typed costs
    expect(weekMoney('2026-01-12', [], inp, '2026-01-20').fixedUsd).toBe(999);
  });
});

describe('buildModel with settled weeks', () => {
  it('a settled week with no loads in the app is still listed, newest first, with the statement\'s net', () => {
    const s = parseSettlements([RAW])[0] as Settlement;
    const m = buildModel([], new Map(), defaultCosts(), () => null, Date.parse('2026-01-21T12:00:00'), [s]);
    expect(m.weeks.map((w) => w.key)).toEqual(['2026-01-19', '2026-01-05']);
    expect(m.weeks[1]!.money.netUsd).toBeCloseTo(919 - 50 * 0.03 * 3.5, 6); // net pay − DEF (assumed) on the billed gallons
  });
});
