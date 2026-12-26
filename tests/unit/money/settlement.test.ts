// Synthetic statements only: real settlements live on the bot, never in this repo.
import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import type { Fillup } from '../../../src/fuel/fillups';
import { defaultCosts } from '../../../src/money/costs';
import { costsFromSettlement, reconcile } from '../../../src/money/reconcile';
import { parseSettlements, type Settlement } from '../../../src/money/settlement';
import { buildWork } from '../../../src/work/model';
import { applySettledFuel, applySettledLoads, settledLookup } from '../../../src/money/settled';
import { missingFuelFaults, tollsTwiceFaults } from '../../../src/today/attention';
import { ledgerInputs, loadMoney, weekMoney, type LedgerInputs, type WeekFacts } from '../../../src/money/ledger';

// Part 5: a trip's fuel comes from the fill-ups (`fuelOf`), a week's fuel is what was bought in it (the work model's facts)
const fuelOf = (f: Record<string, number>): LedgerInputs['fuelOf'] => (id) => (id in f ? { usd: f[id]!, gal: 0, measuredShare: 0, pendingUsd: 0 } : null);
const weeksOf = (facts: Partial<WeekFacts>): LedgerInputs['work'] => ({ week: () => ({ boughtUsd: 0, betweenFuelUsd: 0, loadedMiles: 0, emptyMiles: 0, pendingUsd: 0, ...facts }), trip: () => null });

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
    { type: 'Truck Mileage', description: 'Truck mileage', kind: 'mileage', usd: 60, ratePerMi: 0.1 },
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
      load('b', 'B2', 950, '2026-01-13', '2026-01-11'), // picked up Sunday, delivered the next Tuesday: its pickup week; typed rate differs
      load('c', 'C3', 500, '2026-01-09', '2026-01-08'), // not on the statement
    ];
    const loads = applySettledLoads(typed, [s]);
    const fills = applySettledFuel([fill('f1', '2026-01-07T10:00', 50.4, 190)], [s]);
    const r = reconcile(s, loads, fills, { ...defaultCosts(), tolls: { a: 6 } }, [loads[0]!, loads[1]!, loads[2]!]);
    expect(r.loads.map((c) => [c.load?.id, c.grossDiffUsd, c.sameWeek, c.tollsUsd])).toEqual([['a', 0, true, 6], ['b', -50, true, 10]]);
    expect(r.loads[1]!.appWeek).toBe('2026-01-05');
    expect(r.extra.map((l) => l.id)).toEqual(['c']);
    expect(r.fuel).toMatchObject({ billedUsd: 200, missing: [], priceDiffs: [{ date: '2026-01-07', billedUsd: 200, appUsd: 190 }] });
    expect([r.tollsUsd, r.appTollsUsd]).toEqual([16, 6]);
    expect(r.cutPercent.statement).toBe(12);
    expect(r.otherDeductionsUsd).toBe(625);
  });
  it('a billed fill-up the owner deleted is not added back', () => {
    const added = applySettledFuel([], [s]).map((f) => f.id);
    expect(added.length).toBeGreaterThan(0);
    expect(applySettledFuel([], [s], new Set(added))).toEqual([]);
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
    expect(c.customWeekly).toEqual([{ id: 'k', name: 'PREPASS', usdPerWeek: 5 }, { id: 'id1', name: 'Security Deposit', usdPerWeek: 50 }]); // truck mileage is per mile, not weekly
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
  it('two transactions the same day within a gallon: each gets its own fill-up and id; a typed one takes the closest', () => {
    const two = parseSettlements([{ ...RAW, id: 'ST-2', fuel: [
      { date: '2026-01-07', city: 'A', state: 'UT', gallons: 40.8, retailUsd: 204, invoiceUsd: 163.2 },
      { date: '2026-01-07', city: 'B', state: 'WY', gallons: 40.5, retailUsd: 202.5, invoiceUsd: 162 },
    ] }])[0] as Settlement;
    const added = applySettledFuel([], [two]);
    expect(added.map((x) => [x.id, x.totalUsd]).sort()).toEqual([['S2-20260107', 163.2], ['S2-20260107-2', 162]]);
    expect(applySettledFuel(added, [two])).toEqual(added); // twice = once
    const typed = applySettledFuel([fill('f1', '2026-01-07T10:00', 40.4, 160)], [two]);
    expect(typed.map((x) => [x.id, x.totalUsd]).sort()).toEqual([['S2-20260107', 163.2], ['f1', 162]]);
    expect(applySettledFuel(typed, [two])).toEqual(typed);
  });
  it('the ledger uses the statement for a settled week: typed weekly costs and tolls do not count; maintenance and costs added by hand do', () => {
    const loads = applySettledLoads(typed, [s]);
    const costs = { ...defaultCosts(), fixedWeekly: { ...defaultCosts().fixedWeekly, insurance: 999 }, tolls: { a: 50 }, maintPerMile: 0.1,
      oneOffs: [{ id: 'o1', date: '2026-01-09', name: 'Lumper', usd: 30 }, { id: 'o2', date: '2026-01-11', name: 'Truck mileage (ST-1)', usd: 60 }] };
    const inp = ledgerInputs(fuelOf({ a: 103, c: 100 }), costs, settledLookup([s], loads));
    const a = loadMoney(loads[0]!, inp);
    // the statement's gross, cut and tolls; the fuel is the trip's share of the fill-ups, not a share of the billed fuel
    expect(a).toMatchObject({ grossUsd: 1000, cutUsd: 120, tollsUsd: 6, fuelUsd: 103, fuelSource: 'estimated', settlementId: 'ST-1' });
    expect(loadMoney(loads[1]!, inp)).toMatchObject({ fuelUsd: null, netUsd: null });
    const w = weekMoney('2026-01-05', loads, inp, '2026-01-20');
    const truckMiles = 600; // maintenance on the truck miles the statement charged ($60 at $0.10)
    // net pay $919 − maintenance − the lumper; C3 (not on the statement) adds its pay after the cut (its fuel is in the
    // statement's fuel deduction, the fuel bought)
    expect(w.netPayUsd).toBeCloseTo(919 + (500 - 60), 6);
    expect(w.netUsd).toBeCloseTo(919 - truckMiles * 0.1 - 30 + (500 - 60), 6);
    expect(w.maintUsd).toBeCloseTo(60, 9);
    expect(w).toMatchObject({ grossUsd: 2500, fixedUsd: 565, truckMileageUsd: 60, otherCostsUsd: 30, settlementId: 'ST-1' });
    expect(w.truckMiles).toBeCloseTo(600, 9); // $60 at $0.10 a mile
    expect(w.fuelBoughtUsd).toBe(200);
    expect(w.tollsUsd).toBe(16);
    // a week with no statement still uses the typed costs
    expect(weekMoney('2026-01-12', [], inp, '2026-01-20').fixedUsd).toBe(999);
  });
  it('a week not settled yet is charged the newest statement\'s truck mileage rate on its miles; a weekly "Truck mileage" row no longer counts', () => {
    const next = load('n', 'N1', 2000, '2026-01-14', '2026-01-13'); // 700 loaded + 40 deadhead = 740 truck miles
    const costs = { ...defaultCosts(), customWeekly: [{ id: 'm', name: 'Truck mileage', usdPerWeek: 60 }, { id: 'e', name: 'ELD', usdPerWeek: 30 }] };
    // the work model's week: $500 of fuel bought, 700 loaded and 40 empty miles
    const week = weeksOf({ boughtUsd: 500, loadedMiles: 700, emptyMiles: 40 });
    const inp = ledgerInputs(fuelOf({ n: 500 }), costs, settledLookup([s], [next]), week);
    const w = weekMoney('2026-01-12', [next], inp, '2026-01-25');
    expect(w).toMatchObject({ truckMiles: 740, fixedUsd: 30, miles: 700 });
    expect(w.truckMileageUsd).toBeCloseTo(74, 9); // every truck mile: the empty ones too
    expect(w.netUsd).toBeCloseTo(2000 - 240 - 500 - 74 - 30, 9);
    // no statement with a rate yet: no charge, and the typed row counts as before
    const none = weekMoney('2026-01-12', [next], ledgerInputs(fuelOf({ n: 500 }), costs, undefined, week), '2026-01-25');
    expect(none).toMatchObject({ truckMileageUsd: 0, truckMiles: null, fixedUsd: 90 });
  });
});

describe('the work model with settled weeks (was buildModel of the Money page, Part 12)', () => {
  it('a settled week with no loads in the app is still listed, newest first, with the statement\'s net', () => {
    const s = parseSettlements([RAW])[0] as Settlement;
    const m = buildWork({ loads: [], fillups: [], settlements: [s], costs: defaultCosts(), estimates: {}, edits: {}, facts: [], enrich: {}, now: Date.parse('2026-01-21T12:00:00') });
    expect(m.weeks.map((w) => w.key)).toEqual(['2026-01-19', '2026-01-05']);
    expect(m.weeks[1]!.money.netUsd).toBeCloseTo(919, 6); // the net pay (no DEF any more)
    expect(m.weeks[0]!.money.truckMileageUsd).toBe(0); // this week has no loads, so no miles yet
  });
});

describe('audit fixes', () => {
  const s = parseSettlements([RAW])[0] as Settlement;
  it('advances do not change the profit; reimbursements and other pay add to it', () => {
    const net = (raw: typeof RAW): number | null => {
      const st = parseSettlements([raw])[0]!;
      return weekMoney('2026-01-05', [], ledgerInputs(() => null, defaultCosts(), settledLookup([st], [])), '2026-01-20').netUsd;
    };
    expect(net(RAW)).toBeCloseTo(919, 9);
    // a $300 advance paid during the week is taken back on the statement: net pay $619, profit unchanged
    expect(net({ ...RAW, advancesUsd: 300, netPayUsd: 619 })).toBeCloseTo(919, 9);
    // a $40 reimbursement on top of the earnings
    expect(net({ ...RAW, reimbursementsUsd: 40, netPayUsd: 959 })).toBeCloseTo(959, 9);
    expect(parseSettlements([{ ...RAW, advancesUsd: 300, reimbursementsUsd: 40, otherPayUsd: 5 }])[0]).toMatchObject({ advancesUsd: 300, otherPayUsd: 45 });
  });

  it('break-even is the week\'s costs over all its loaded miles; earned per mile only the loads with a rate', () => {
    const a = load('a', 'X1', 2000, '2026-01-14', '2026-01-13');
    const b = load('b', 'X2', 1000, '2026-01-15', '2026-01-14'); // waiting for fuel, with $50 of tolls
    const c = load('c', 'X3', null, '2026-01-16', '2026-01-15'); // no rate
    const costs = { ...defaultCosts(), maintPerMile: 0.1, tolls: { b: 50 }, fixedWeekly: { ...defaultCosts().fixedWeekly, insurance: 70 } };
    const inp = ledgerInputs(fuelOf({ a: 500 }), costs, settledLookup([s], []), weeksOf({ boughtUsd: 500, loadedMiles: 2100, emptyMiles: 120 }));
    const w = weekMoney('2026-01-12', [a, b, c], inp, '2026-01-25');
    // $500 fuel bought + $50 tolls + 2,220 truck mi × ($0.10 mileage + $0.10 maintenance) + the week's $70, over 2,100 loaded miles
    expect(w.breakEvenPerMile).toBeCloseTo((500 + 50 + 2220 * 0.2 + 70) / 2100, 9);
    // gross after the cut of a and b over their 1,400 loaded miles (c has no rate: its miles do not count)
    expect(w.earnedPerMile).toBeCloseTo((3000 * 0.88) / 1400, 9);
    // the net still takes every truck mile's charges: the truck drove them
    expect(w.truckMileageUsd).toBeCloseTo(740 * 3 * 0.1, 9);
    expect(w.maintUsd).toBeCloseTo(740 * 3 * 0.1, 9);
  });

  it('a fill-up saved with Now late in the evening matches the statement by the day on the clock, not the UTC day', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const evening = new Date(2026, 0, 7, 21, 30).toISOString(); // Jan 7 9:30 pm in New York = Jan 8 in UTC
      expect(evening.slice(0, 10)).toBe('2026-01-08');
      const f = applySettledFuel([{ ...fill('f1', evening, 50.2, 190), whenIsNow: true }], [s]);
      expect(f).toHaveLength(1);
      expect(f[0]).toMatchObject({ id: 'f1', totalUsd: 200, typedTotalUsd: 190 });
      expect(reconcile(s, [], f, defaultCosts()).fuel.priceDiffs).toEqual([{ date: '2026-01-07', billedUsd: 200, appUsd: 190 }]);
    } finally {
      if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
  });

  it('reconcile: a load delivered in the pay week is in the same week', () => {
    const l = applySettledLoads([load('a', 'A1', 1000, '2026-01-07', '2026-01-06')], [s]);
    expect(reconcile(s, l, [], defaultCosts()).loads[0]!.sameWeek).toBe(true);
  });
});

describe('audit fixes, 2026-12-26 (made-up statements)', () => {
  const A = load('l1', 'A1', 1000, '2026-01-07', '2026-01-06');
  const LATER = { ...RAW, id: 'ST-2', statementDate: '2026-01-20', periodStart: '2026-01-12', periodEnd: '2026-01-18', loads: [], fuel: [], tolls: [{ date: '2026-01-07', plaza: 'P3', usd: 9, loadNo: 'A1' }] };
  it('a toll billed a week late is still the load’s; each week keeps its own statement’s tolls', () => {
    const look = settledLookup(parseSettlements([RAW, LATER]), [A]);
    expect(look.load('l1')!.tollsUsd).toBe(15);
    expect(look.week('2026-01-05')!.tollsUsd).toBe(16);
  });
  it('tolls nobody typed or billed are not known, not zero', () => {
    const inp = ledgerInputs(fuelOf({ x: 100 }), defaultCosts());
    expect(loadMoney(load('x', 'X', 1000, '2026-02-02', '2026-02-01'), inp)).toMatchObject({ tollsUsd: 0, tollsKnown: false });
    expect(loadMoney(load('x', 'X', 1000, '2026-02-02', '2026-02-01'), ledgerInputs(fuelOf({ x: 100 }), { ...defaultCosts(), tolls: { x: 0 } })).tollsKnown).toBe(true);
  });
  it('a fill-up the bot matched a day off is not added a second time', () => {
    const f = { ...fill('f1', '2026-01-08', 50, 200), settlement: 'ST-1', settlementTx: '2026-01-07 H OH 50' };
    expect(applySettledFuel([f], parseSettlements([RAW]))).toHaveLength(1);
    expect(missingFuelFaults(parseSettlements([RAW])[0]!, [f])).toEqual([]);
    expect(missingFuelFaults(parseSettlements([RAW])[0]!, [])[0]!.detail).toContain('Jan 7, H, OH, 50.0 gal');
  });
  it('names a typed cost that repeats the statement’s tolls', () => {
    const s = parseSettlements([RAW])[0]!, cost = { id: 'c', date: '2026-01-06', name: 'Tolls', usd: 16 };
    expect(tollsTwiceFaults(s, [cost])).toHaveLength(1);
    expect(tollsTwiceFaults(s, [{ ...cost, usd: 40 }, { ...cost, name: 'Parking' }, { ...cost, date: '2026-01-20' }])).toEqual([]);
  });
});
