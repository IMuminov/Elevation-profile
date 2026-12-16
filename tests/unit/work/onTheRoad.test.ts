// A trip that is still on the road, and fill-ups with a date but no time (found on a real week, 2026-12-16): a trip one
// third done must not weigh like a whole trip, must not be told its GPS is short, and has no per-hour rate yet; a tank
// shared by two trips on a guessed hour is an estimate. Everything is made up.
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { allocate, type FuelPlan, type FuelSpan } from '../../../src/work/fuelAlloc';
import { fuelTimeline } from '../../../src/work/intervals';
import { buildWork, drivenSoFar, type WorkInput } from '../../../src/work/model';
import { standsOn } from '../../../src/weeks-page/standsOn';
import { measuredChip } from '../../../src/weeks-page/fuelSection';
import { load, Z } from './helpers';

const H = 3_600_000;
const plan: FuelPlan = { mpg: 6.7, idleGalPerH: 0.8, runMph: 55 };
const fill = (id: string, when: string, gallons: number, totalUsd: number): Fillup => ({
  id, gallons, pricePerGal: totalUsd / gallons, totalUsd, retailPerGal: null, receiptNo: null, odometer: null, engineMinutes: null,
  tz: 'America/New_York', when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: `${when.slice(0, 10)}T12:00:00Z`,
});
const span = (id: string, start: string, end: string, miles: number): FuelSpan => ({ id, startTs: Z(start), endTs: Z(end), miles, milesFromTs: Z(start), milesToTs: Z(end) });

describe('the miles of a trip still on the road', () => {
  const from = Z('2026-11-10T08:00:00Z'), to = from + 30 * H;
  it('a finished trip, or one with no miles, is left as it is', () => {
    expect(drivenSoFar(1800, from, to, to + H, null)).toEqual({ miles: 1800, milesFromTs: from, milesToTs: to });
    expect(drivenSoFar(null, from, to, from + 10 * H, null)).toEqual({ miles: null, milesFromTs: from, milesToTs: to });
  });
  it('the GPS miles since the pickup when the recording covers the drive so far', () => {
    const gps = (): { miles: number; coverage: number } => ({ miles: 640, coverage: 0.97 });
    expect(drivenSoFar(1800, from, to, from + 10 * H, gps)).toEqual({ miles: 640, milesFromTs: from, milesToTs: from + 10 * H });
  });
  it('the share of the clock when the recording is thin or missing; never more than the load', () => {
    expect(drivenSoFar(1800, from, to, from + 10 * H, null).miles).toBeCloseTo(600, 9);
    expect(drivenSoFar(1800, from, to, from + 10 * H, () => ({ miles: 100, coverage: 0.4 })).miles).toBeCloseTo(600, 9);
    expect(drivenSoFar(1800, from, to, from + 10 * H, () => ({ miles: 2500, coverage: 1 })).miles).toBe(1800);
  });
  it('not picked up yet: no miles so far', () => {
    expect(drivenSoFar(1800, from, to, from - H, null).miles).toBe(0);
  });
});

describe('a load in progress in the model', () => {
  const l = load('R1', '11-10-2026 08:00', '11-12-2026 08:00', { rate: 4000, miles: { deadhead: 0, loaded: 1800, total: 1800 } });
  const pickupTs = Z('2026-11-10T13:00:00Z');
  const base: WorkInput = {
    loads: [l], fillups: [], settlements: [], costs: null, estimates: {}, facts: [], enrich: {}, stops: [], now: pickupTs + 12 * H,
    edits: { R1: { v: 1, pickupTs, pickupEndTs: pickupTs + H } },
    gps: () => ({ miles: 600, coverage: 0.98 }), // a third of the load's miles so far
  };
  it('is not told its GPS is short of the load, and has no per-hour figures yet', () => {
    const t = buildWork(base).trips[0]!;
    expect(t.status).toBe('loaded');
    expect(t.notes.map((n) => n.text).filter((x) => x.startsWith('GPS:'))).toEqual([]);
    expect(t.money.rates.netPerHour).toBeNull();
    expect(t.money.rates.netPerDrivingHour).toBeNull();
  });
  it('once delivered, the same GPS is checked and the per-hour figure is there', () => {
    const done = buildWork({ ...base, now: pickupTs + 60 * H, edits: { R1: { v: 1, pickupTs, pickupEndTs: pickupTs + H, deliveryTs: pickupTs + 30 * H, deliveryEndTs: pickupTs + 31 * H } } }).trips[0]!;
    expect(done.status).toBe('closed');
    expect(done.notes.some((n) => n.text.startsWith('GPS: 600 mi'))).toBe(true);
  });
});

describe('a fill-up with a date but no time', () => {
  const spans = [span('A', '2026-11-09T12:00:00Z', '2026-11-10T10:00:00Z', 300), span('B', '2026-11-10T10:00:00Z', '2026-11-11T02:00:00Z', 500)];
  it('shared by two trips: each share is an estimate, the tank still adds up', () => {
    const tl = fuelTimeline([fill('f0', '2026-11-09T06:00', 150, 570), fill('f1', '2026-11-10', 100, 380), fill('f2', '2026-11-11T06:00', 60, 240)], 'America/New_York');
    const r = allocate(tl, spans, plan);
    const A = r.spans.get('A')!.fuel, B = r.spans.get('B')!.fuel;
    expect(A.dateOnly).toBe(true);
    expect(A.measuredShare).toBe(0);
    expect(B.dateOnly).toBe(true);
    expect(A.gal! + B.gal!).toBeCloseTo(160, 6);
    expect(measuredChip(A, 1)).toBe('Estimate · a fill-up has no time');
  });
  it('one trip alone in the tank: still measured', () => {
    const tl = fuelTimeline([fill('f0', '2026-11-09T06:00', 150, 570), fill('f1', '2026-11-11', 100, 380)], 'America/New_York');
    const A = allocate(tl, [span('A', '2026-11-09T12:00:00Z', '2026-11-10T10:00:00Z', 300)], plan).spans.get('A')!.fuel;
    expect(A.dateOnly).toBeUndefined();
    expect(A.measuredShare).toBe(1);
  });
  it('the trip says why and what to do', () => {
    const l = load('D1', '11-09-2026 08:00', '11-10-2026 05:00', { miles: { deadhead: 0, loaded: 300, total: 300 } });
    const base = buildWork({ loads: [l], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops: [], now: Z('2026-11-20T12:00:00Z') }).trips[0]!;
    const lines = standsOn({ ...base, fuel: { ...base.fuel, gal: 60, usd: 228, measuredShare: 0, dateOnly: true } });
    expect(lines).toContainEqual({ level: 'info', text: 'Fuel: estimated, because a fill-up has a date but no time', fix: 'Type the time with each fill-up in the bot' });
  });
});
