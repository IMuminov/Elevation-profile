// The last tank before now (audit, 2026-12-26): a gap the Trip Logger did not see enough of has no miles, and its tank was
// shared by hours, so a day parked took the fuel of a day driven. Everything is made up.
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { allocate, milesTier, type FuelPlan, type FuelSpan } from '../../../src/work/fuelAlloc';
import { fuelTimeline } from '../../../src/work/intervals';
import { aheadOf } from '../../../src/work/model';
import type { SpanGps } from '../../../src/work/miles';
import { Z } from './helpers';

const plan: FuelPlan = { mpg: 7, idleGalPerH: 0, runMph: 55 };
const fill = (id: string, when: string, gallons: number, odometer: number | null): Fillup => ({
  id, gallons, pricePerGal: 4, totalUsd: gallons * 4, retailPerGal: null, receiptNo: null, odometer, engineMinutes: null,
  tz: 'America/New_York', when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: `${when}:00Z`,
});
const span = (id: string, a: string, b: string, miles: number | null): FuelSpan => ({ id, startTs: Z(a), endTs: Z(b), miles, milesFromTs: Z(a), milesToTs: Z(b) });
// a trip of 700 miles in 20 h, then 28 h after it with no miles known, in one tank
const spans = [span('T', '2026-12-08T13:00:00Z', '2026-12-09T09:00:00Z', 700), span('gap', '2026-12-09T09:00:00Z', '2026-12-10T13:00:00Z', null)];
const run = (dash: number | null, gps: SpanGps | null) => {
  const f = [fill('a', '2026-12-08T08:00', 100, 500), fill('b', '2026-12-10T08:00', 120, dash)];
  return allocate(fuelTimeline(f, 'America/New_York', []), spans, plan, [milesTier(plan)], gps ? () => gps : null);
};

describe('a tank with a gap whose miles are not known', () => {
  it('takes the dash miles the trip did not drive, not the hours', () => {
    const r = run(840, null), ground = r.intervals[0]!;
    expect(ground.method).toBe('miles');
    // the trip drove 700 of about 840 miles: it burned about five sixths of the 120 gallons, not 20 h of 48 h
    expect(r.spans.get('T')!.fuel.gal!).toBeGreaterThan(95);
    expect(r.spans.get('T')!.fuel.gal! + r.spans.get('gap')!.fuel.gal!).toBeCloseTo(120, 9);
  });
  it('without a dash reading takes the miles the track saw, when it saw enough', () => {
    const r = run(null, { miles: 100, coverage: 0.6 });
    expect(r.intervals[0]!.method).toBe('miles');
    expect(r.spans.get('gap')!.fuel.gal!).toBeCloseTo(15, 6);
  });
  it('with neither, only the hours are left', () => {
    expect(run(null, { miles: 100, coverage: 0.2 }).intervals[0]!.method).toBe('time');
  });
});

describe('the fuel still ahead of a trip under way', () => {
  it('is the plan for the miles not driven yet; not known without a plan', () => {
    expect(aheadOf({ usd: 400 }, 800, 200)).toBe(300);
    expect(aheadOf({ usd: 400 }, 800, 900)).toBe(0);
    expect(aheadOf(null, 800, 200)).toBeNull();
  });
});
