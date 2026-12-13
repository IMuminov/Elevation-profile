// Part 5 (docs/WEEKS_TRIPS_PLAN.md §4.6–§4.8): trip money, between loads, the week by the paycheck and by the work.
// The example of §4.6 to the cent; a made-up statement's net pay; I4, I6, I8 on the fixture. Everything is made up.
import { describe, expect, it } from 'vitest';
import { defaultCosts, type CostSettings } from '../../../src/money/costs';
import { ledgerInputs } from '../../../src/money/ledger';
import { parseSettlements, type Settlement } from '../../../src/money/settlement';
import { settledLookup } from '../../../src/money/settled';
import { betweenMoney } from '../../../src/work/betweenMoney';
import { buildWork, type WorkInput } from '../../../src/work/model';
import { compareOf, tripRates, weekRates } from '../../../src/work/rates';
import { fuelPlanOf, tripMoney } from '../../../src/work/tripMoney';
import type { Trip, Week, WorkModel } from '../../../src/work/types';
import type { FuelRecord } from '../../../src/loads/fuelRecord';
import { FIXTURE, load, Z } from './helpers';

const input = (over: Partial<WorkInput> = {}): WorkInput => ({
  loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {},
  stops: FIXTURE.stops, now: FIXTURE.now, ...over,
});
const H = 3_600_000;
const sum = (xs: readonly number[]): number => xs.reduce((t, x) => t + x, 0);
/** A made-up statement in another week that prints the carrier's truck mileage rate: $0.10 a mile. */
const rateStatement = (): Settlement => parseSettlements([{
  id: 'ST-RATE', statementDate: '2026-10-06', periodStart: '2026-09-28', periodEnd: '2026-10-04', checkDate: '2026-10-08', tariffPercent: 88,
  earningsUsd: 0, deductionsUsd: 10, netPayUsd: -10, loads: [],
  deductions: [{ type: 'Truck Mileage', description: 'Made-up', kind: 'mileage', usd: 10, ratePerMi: 0.1 }], fuel: [], tolls: [],
}])[0]!;
const costs = (over: Partial<CostSettings> = {}): CostSettings => ({ ...defaultCosts(), ...over });

describe('trip money (§4.6)', () => {
  it('the example of §4.6 to the cent: earned $1,784.00, truck $117.00, fixed $141.67, net $1,525.33', () => {
    const l = load('A', '12-07-2026 08:00', '12-08-2026 18:00', { rate: 2400, miles: { deadhead: 96, loaded: 780, total: 876 } });
    const base = buildWork(input({ loads: [l], fillups: [], settlements: [], stops: [], now: Z('2026-12-12T12:00:00Z') })).trips[0]!;
    const t: Trip = { ...base, startTs: Z('2026-12-07T13:00:00Z'), endTs: Z('2026-12-07T13:00:00Z') + 34 * H, fuel: { ...base.fuel, usd: 310, gal: 80, measuredShare: 1 } };
    const c = costs({ tolls: { A: 18 }, maintPerMile: 0.05, fixedWeekly: { truckPayment: 700, insurance: 0, permits: 0, iftaFee: 0, other: 0 } });
    const m = tripMoney(t, { ledger: ledgerInputs(() => t.fuel, c, settledLookup([rateStatement()], [l])), now: Z('2026-12-12T12:00:00Z') });
    expect(m).toMatchObject({ grossUsd: 2400, fuelUsd: 310, tollsUsd: 18 });
    expect(m.cutUsd).toBeCloseTo(288, 9);
    expect(m.earnedUsd).toBeCloseTo(1784, 9);
    expect(m.truckUsd).toBeCloseTo(117, 9); // 780 mi × ($0.10 + $0.05)
    expect(m.fixedUsd!.toFixed(2)).toBe('141.67'); // 34 h of a $700 week
    expect(m.netUsd!.toFixed(2)).toBe('1525.33');
    expect(m.rates.grossPerLoadedMile).toBeCloseTo(2400 / 780, 9);
    expect(m.rates.netPerHour).toBeCloseTo(m.netUsd! / 34, 9);
    expect(m.rates.netPerDrivingHour).toBeNull(); // no track: no moving hours
  });
  it('a trip on a statement takes the statement\'s gross, cut and tolls (I7)', () => {
    const m = buildWork(input());
    const l3 = m.trips.find((t) => t.id === 'L3')!;
    expect(l3.money).toMatchObject({ grossUsd: 1000, settlementId: 'ST-TEST-1' });
    expect(l3.money.cutUsd).toBeCloseTo(120, 9); // gross − paid
  });
  it('a booked trip\'s fuel is its plan: the saved estimate\'s loaded share, all of it pending', () => {
    const rec = { loadedMiles: 500, deadheadMiles: 100, gallons: 90, costUsd: 360 } as FuelRecord;
    expect(fuelPlanOf(rec)).toMatchObject({ gal: 75, usd: 300, pendingGal: 75, pendingUsd: 300, measuredShare: 0, method: 'estimate' });
    expect(fuelPlanOf({ ...rec, costUsd: null })).toBeNull();
    const m = buildWork(input({ estimates: { L9: { ...rec, loadId: 'L9' } } }));
    const l9 = m.trips.find((t) => t.id === 'L9')!;
    expect(l9.status).toBe('booked');
    expect(l9.money.fuelUsd).toBeCloseTo(300, 9);
    expect(l9.money.earnedUsd).not.toBeNull();
  });
});

describe('between loads (§4.6)', () => {
  it('the residuals: the week\'s truck and fixed costs less the trips\' shares, plus its gap pieces\' fuel', () => {
    const b = betweenMoney({ truckUsd: 200, fixedUsd: 700, betweenFuelUsd: 58.58 }, [{ truckUsd: 117, fixedUsd: 141.67 }, { truckUsd: 50, fixedUsd: null }]);
    expect(b.truckUsd).toBeCloseTo(33, 9);
    expect(b.fixedUsd).toBeCloseTo(558.33, 9);
    expect(b.costUsd).toBeCloseTo(58.58 + 33 + 558.33, 9);
    expect(betweenMoney({ truckUsd: 0, fixedUsd: 0, betweenFuelUsd: null }, []).costUsd).toBeNull();
  });
});

describe('the week (§4.7)', () => {
  it('a made-up statement\'s net pay, to the cent: a statement-only week, and a week with trips not on it', () => {
    const only = buildWork(input({ loads: [], fillups: [] }));
    expect(only.weeks.find((w) => w.key === '2026-11-16')!.money.netPayUsd.toFixed(2)).toBe('1660.00');
    const m = buildWork(input());
    const w = m.weeks.find((x) => x.key === '2026-11-16')!;
    expect(w.status).toBe('settled');
    const extra = w.trips.filter((t) => t.money.settlementId === null);
    expect(extra.map((t) => t.id)).toEqual(['L5', 'L6']);
    const extraPay = sum(extra.map((t) => t.money.grossUsd! - t.money.cutUsd! - t.money.tollsUsd));
    expect((w.money.netPayUsd - extraPay).toFixed(2)).toBe('1660.00');
    expect(w.money.fuelBoughtUsd).toBe(0); // the statement's fuel deduction (none), not the fill-ups
  });

  it('I4: a week\'s totals are the sums over its trips and its gap pieces', () => {
    const m = buildWork(input({ costs: costs({ maintPerMile: 0.05, fixedWeekly: { truckPayment: 700, insurance: 0, permits: 0, iftaFee: 0, other: 0 } }) }));
    for (const w of m.weeks) {
      expect(w.miles.loaded).toBeCloseTo(sum(w.trips.map((t) => t.miles.loaded?.v ?? 0)), 9);
      if (w.status !== 'settled') expect(w.money.grossUsd).toBeCloseTo(sum(w.trips.map((t) => t.money.grossUsd ?? 0)), 9);
      if (w.between.fuelUsd !== null) expect(w.between.fuelUsd).toBeCloseTo(sum(w.between.pieces.map((p) => p.fuel.usd!)), 9);
      if (w.money.fuelBurnedUsd !== null) expect(w.money.fuelBurnedUsd).toBeCloseTo(sum(w.trips.map((t) => t.money.fuelUsd!)) + (w.between.fuelUsd ?? 0), 9);
      if (w.work) {
        expect(w.work.tripsUsd).toBeCloseTo(sum(w.trips.map((t) => t.money.netUsd!)), 9);
        expect(w.between.costUsd).toBeCloseTo((w.between.fuelUsd ?? 0) + w.between.truckUsd! + w.between.fixedUsd!, 9);
        expect(w.between.truckUsd! + sum(w.trips.map((t) => t.money.truckUsd!))).toBeCloseTo(w.money.truckMileageUsd + w.money.maintUsd, 9);
        expect(w.between.fixedUsd! + sum(w.trips.map((t) => t.money.fixedUsd!))).toBeCloseTo(w.money.fixedUsd, 9);
        expect(w.work.tankUsd).toBeCloseTo(w.money.fuelBurnedUsd! - w.money.fuelBoughtUsd, 9);
      }
    }
  });

  it('I6: no rate, no miles, no fill-ups: null and drawn as "—", never 0', () => {
    const now = Z('2026-12-12T12:00:00Z');
    const noRate = load('R', '12-07-2026 08:00', '12-08-2026 08:00', { rate: null });
    const noMiles = load('M', '12-09-2026 08:00', '12-10-2026 08:00', { miles: { deadhead: null, loaded: null, total: null } });
    const m = buildWork(input({ loads: [noRate, noMiles], fillups: [], settlements: [], stops: [], now }));
    const [r, mi] = [m.trips.find((t) => t.id === 'R')!, m.trips.find((t) => t.id === 'M')!];
    expect(r.money).toMatchObject({ grossUsd: null, cutUsd: null, earnedUsd: null, netUsd: null });
    expect(r.money.rates).toEqual({ grossPerLoadedMile: null, earnedPerLoadedMile: null, netPerLoadedMile: null, netPerHour: null, netPerDrivingHour: null });
    expect(mi.miles.loaded).toBeNull();
    expect(mi.money.truckUsd).toBeNull();
    expect(mi.money.netUsd).toBeNull();
    // no fill-up anywhere: no price, so no fuel dollars, no earned
    expect(r.fuel.usd).toBeNull();
    expect(mi.money.fuelUsd).toBeNull();
    const w = m.weeks.find((x) => x.key === '2026-12-07')!;
    expect(w.work).toBeNull();
    expect(w.money.workMissing).toMatch(/TEST-R: no rate|TEST-M/);
    expect(w.money.fuelBurnedUsd).toBeNull();
    expect(w.money.tankDeltaUsd).toBeNull();
    expect(w.miles.empty).toBeNull(); // the gap before M: no statement, no track, no board deadhead
    expect(w.rates.netPerMile).toBeNull();
    expect(w.rates.emptyShare).toBeNull();
    expect(w.between.costUsd).toBeNull();
  });

  it('I8 on every week of the fixture, settled and open: the paycheck\'s net = the work\'s net, to the cent', () => {
    const withRate = [...FIXTURE.settlements, rateStatement()];
    const runs: WorkModel[] = [
      buildWork(input()),
      buildWork(input({
        settlements: withRate,
        costs: costs({
          maintPerMile: 0.05, tolls: { L2: 18, L5: 7 },
          fixedWeekly: { truckPayment: 700, insurance: 140, permits: 0, iftaFee: 0, other: 0 },
          oneOffs: [{ id: 'p', date: '2026-11-25', name: 'Parking', usd: 25, kind: 'parking' }, { id: 's', date: '2026-11-17', name: 'Scale', usd: 14, kind: 'scale' }],
        }),
      })),
    ];
    let checked = 0;
    for (const m of runs) {
      for (const w of m.weeks) {
        if (w.trips.some((t) => t.money.netUsd === null)) {
          expect(w.work).toBeNull();
          expect(w.money.workMissing).not.toBeNull();
          continue;
        }
        expect(w.work).not.toBeNull();
        const v = w.work!;
        expect(Math.abs(v.tripsUsd - v.betweenUsd - v.otherCostsUsd + v.tankUsd - w.money.netUsd!)).toBeLessThan(0.005);
        expect(v.netUsd.toFixed(2)).toBe(w.money.netUsd!.toFixed(2));
        checked++;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(6); // the closed and settled weeks of both runs
    const settled = runs[1]!.weeks.find((w) => w.status === 'settled')!;
    expect(settled.work).not.toBeNull();
  });

  it('the costs added by hand count once, in the week of their date, on no trip', () => {
    const plain = buildWork(input());
    const added = buildWork(input({ costs: costs({ oneOffs: [{ id: 'p', date: '2026-11-25', name: 'Parking', usd: 25, kind: 'parking' }] }) }));
    const k = '2026-11-23';
    const [a, b] = [plain.weeks.find((w) => w.key === k)!, added.weeks.find((w) => w.key === k)!];
    expect(b.money.otherCostsUsd).toBe(25);
    expect(b.money.netUsd! - a.money.netUsd!).toBeCloseTo(-25, 9);
    expect(b.trips.map((t) => t.money.netUsd)).toEqual(a.trips.map((t) => t.money.netUsd));
    for (const w of added.weeks.filter((x) => x.key !== k)) expect(w.money.otherCostsUsd).toBe(0);
  });

  it('the current week: "so far" rates, net after refilling takes off the pending fuel', () => {
    const m = buildWork(input());
    const w = m.weeks.find((x) => x.status === 'current')!;
    expect(w.money.netAfterRefillUsd).toBeCloseTo(w.money.netUsd! - w.money.pendingFuelUsd, 9);
    const hours = (FIXTURE.now - Z('2026-11-30T05:00:00Z')) / H; // since Monday 00:00 Eastern
    expect(w.rates.netPerHour168).toBeCloseTo(w.money.netUsd! / hours, 6);
    expect(m.weeks.find((x) => x.status === 'closed')!.money.netAfterRefillUsd).toBeNull();
  });
});

describe('rates (§4.8)', () => {
  it('a whole week: per hour of 168, per day of 7, per mile of all miles, cost per mile, empty share', () => {
    const r = weekRates({ netUsd: 1680, grossUsd: 4000, loadedMiles: 1800, emptyMiles: 200, soFar: null, hoursOnLoads: 84 });
    expect(r).toMatchObject({ netPerHour168: 10, netPerDay: 240, netPerMile: 0.84, emptyShare: 0.1, hoursOnLoads: 0.5 });
    expect(r.grossPerLoadedMile).toBeCloseTo(4000 / 1800, 9);
    expect(r.costPerMile).toBeCloseTo((4000 - 1680) / 2000, 9);
    const soFar = weekRates({ netUsd: 600, grossUsd: 1000, loadedMiles: 500, emptyMiles: null, soFar: { hours: 60, days: 3 }, hoursOnLoads: 20 });
    expect(soFar).toMatchObject({ netPerHour168: 10, netPerDay: 200, netPerMile: null, emptyShare: null, costPerMile: null });
  });
  it('a trip: null when the numerator or the divisor is', () => {
    expect(tripRates({ grossUsd: 2400, earnedUsd: 1784, netUsd: null }, 780, 34, null)).toEqual({
      grossPerLoadedMile: 2400 / 780, earnedPerLoadedMile: 1784 / 780, netPerLoadedMile: null, netPerHour: null, netPerDrivingHour: null,
    });
    expect(tripRates({ grossUsd: 2400, earnedUsd: 1784, netUsd: 1525 }, null, 0, 36_000).netPerDrivingHour).toBeCloseTo(152.5, 9);
  });
  it('a week is compared with the mean of the weeks before it that have each rate', () => {
    const wk = (a: number | null, b: number | null): Pick<Week, 'rates'> => ({ rates: { netPerHour168: a, netPerMile: b, grossPerLoadedMile: 3, netPerDay: null, costPerMile: null, emptyShare: null, hoursOnLoads: null } });
    expect(compareOf([])).toBeNull();
    expect(compareOf([wk(10, null), wk(20, 1), wk(null, 2)])).toEqual({ weeks: 3, netPerHour168: 15, netPerMile: 1.5, grossPerLoadedMile: 3 });
    expect(compareOf([wk(1, 1), wk(1, 1), wk(1, 1), wk(1, 1), wk(99, 99)])!.netPerHour168).toBe(1); // the newest 4 only
    const m = buildWork(input());
    expect(m.weeks.find((w) => w.status === 'current')!.compare!.weeks).toBe(3);
  });
});
