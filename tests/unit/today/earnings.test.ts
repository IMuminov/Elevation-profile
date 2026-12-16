import { describe, expect, it } from 'vitest';
import { extrapolateAlong, liveEarnings, perHourSoFar, type EarningsInput } from '../../../src/today/earnings';

const MI = 1609.344;
const H = 3_600_000;
const PICKUP = Date.parse('2026-12-09T14:00:00Z');
// $10,000 for a 2,000-mile load (2,000 route miles too), 12% cut, $1,600 of fuel, 40 hours from pickup to delivery
const base: EarningsInput = {
  rate: 10_000, cutPercent: 12, fuelUsd: 1_600, pickupAt: PICKUP, deliveryAt: PICKUP + 40 * H, now: PICKUP + 3 * H,
  routeM: 2_000 * MI, alongM: 200 * MI, loadMiles: 2_000,
};

describe('liveEarnings', () => {
  it('counts by the route: net over the load miles, times the miles done', () => {
    const e = liveEarnings(base);
    expect(e?.source).toBe('gps');
    expect(e?.netUsd).toBeCloseTo(8_800);
    expect(e?.perMile).toBeCloseTo(4.4);
    expect(e?.fraction).toBeCloseTo(0.1);
    expect(e?.earnedUsd).toBeCloseTo(880);
    expect(e?.milesDone).toBeCloseTo(200);
  });
  it('fuel burns in step with the miles; kept is earned minus fuel', () => {
    const e = liveEarnings(base);
    expect(e?.fuelUsd).toBeCloseTo(160);
    expect(e?.fuelPerMile).toBeCloseTo(0.8);
    expect(e?.keptUsd).toBeCloseTo(720);
  });
  it('per hour: earned so far over the hours since pickup; planned: net over the delivery window', () => {
    const e = liveEarnings(base);
    expect(e?.perHour).toBeCloseTo(880 / 3);
    expect(e?.plannedPerHour).toBeCloseTo(8_800 / 40);
  });
  it('no per hour in the first minutes after pickup', () => {
    expect(liveEarnings({ ...base, now: PICKUP + 5 * 60_000 })?.perHour).toBeNull();
  });
  it('without the tracker: counts by the clock', () => {
    const e = liveEarnings({ ...base, alongM: null, now: PICKUP + 10 * H });
    expect(e?.source).toBe('clock');
    expect(e?.fraction).toBeCloseTo(0.25);
    expect(e?.earnedUsd).toBeCloseTo(2_200);
    expect(e?.perMile).toBeCloseTo(4.4);
  });
  it('miles are the load\'s (as on Money), the route standing in only when the load has none', () => {
    // the route on the map is 1,860 mi, the load says 2,000: $/mi and miles done follow the load
    const e = liveEarnings({ ...base, routeM: 1_860 * MI, alongM: 930 * MI, now: PICKUP + 20 * H });
    expect(e?.fraction).toBeCloseTo(0.5);
    expect(e?.perMile).toBeCloseTo(4.4);
    expect(e?.milesDone).toBeCloseTo(1_000);
    expect(liveEarnings({ ...base, loadMiles: null })?.perMile).toBeCloseTo(4.4);
    expect(liveEarnings({ ...base, loadMiles: null, routeM: 1_000 * MI, alongM: 100 * MI })?.perMile).toBeCloseTo(8.8);
    expect(liveEarnings({ ...base, loadMiles: null, routeM: null, alongM: null })?.perMile).toBeNull();
  });
  it('no per hour when the tracker is far ahead of the clock (not a believable rate)', () => {
    // 72% of the route done 20 minutes after pickup
    const e = liveEarnings({ ...base, alongM: 1_440 * MI, now: PICKUP + 20 * 60_000 });
    expect(e?.earnedUsd).toBeCloseTo(6_336);
    expect(e?.perHour).toBeNull();
    expect(e?.plannedPerHour).toBeCloseTo(220);
  });
  it('clamps to the whole load and to nothing', () => {
    expect(liveEarnings({ ...base, alongM: 3_000 * MI })?.earnedUsd).toBeCloseTo(8_800);
    expect(liveEarnings({ ...base, alongM: null, now: PICKUP - H })?.earnedUsd).toBe(0);
  });
  it('unknown fuel leaves fuel and kept empty, the rest still counts', () => {
    const e = liveEarnings({ ...base, fuelUsd: null });
    expect(e?.fuelUsd).toBeNull();
    expect(e?.keptUsd).toBeNull();
    expect(e?.earnedUsd).toBeCloseTo(880);
  });
  it('nothing to count with no rate, no pickup time, or neither a route nor a delivery time', () => {
    expect(liveEarnings({ ...base, rate: null })).toBeNull();
    expect(liveEarnings({ ...base, pickupAt: null })).toBeNull();
    expect(liveEarnings({ ...base, alongM: null, deliveryAt: null })).toBeNull();
  });
});

describe('extrapolateAlong', () => {
  it('moves on at the speed, capped in time and at the route end', () => {
    expect(extrapolateAlong(1_000, 25, 400, 1_000, 10_000)).toBeCloseTo(1_010);
    expect(extrapolateAlong(1_000, 25, 5_000, 1_000, 10_000)).toBeCloseTo(1_025);
    expect(extrapolateAlong(9_990, 25, 1_000, 1_000, 10_000)).toBe(10_000);
    expect(extrapolateAlong(1_000, null, 500, 1_000, 10_000)).toBe(1_000);
  });
});

describe('perHourSoFar', () => {
  it('needs the minimum time since pickup', () => {
    expect(perHourSoFar(100, 0.1, 200)).toBeNull();
    expect(perHourSoFar(100, -1, 200)).toBeNull();
    expect(perHourSoFar(100, 1, 200)).toBe(100);
  });
  it('is dropped above the ratio to the planned rate, or above the absolute ceiling', () => {
    expect(perHourSoFar(600, 1, 400)).toBeNull(); // over $500/h
    expect(perHourSoFar(450, 1, 100)).toBeNull(); // 4.5 × planned
    expect(perHourSoFar(250, 1, 100)).toBe(250);
    expect(perHourSoFar(450, 1, null)).toBe(450); // no plan: only the ceiling
    expect(perHourSoFar(2_285, 1, null)).toBeNull();
  });
});

describe('net profit and estimated MPG', () => {
  it('projects gross − cut − fuel and estimates MPG from miles over gallons', () => {
    const e = liveEarnings({ ...base, fuelGal: 400, loadMiles: 2_400 });
    expect(e?.projectedProfitUsd).toBeCloseTo(10_000 * 0.88 - 1_600);
    expect(e?.estMpg).toBeCloseTo(6);
  });
  it('keeps the all-mile MPG when the booked distance differs from the routed miles', () => {
    expect(liveEarnings({ ...base, fuelGal: 100, loadMiles: 870, plannedMpg: 7 })?.estMpg).toBe(7);
  });
  it('is null without fuel', () => {
    const e = liveEarnings({ ...base, fuelUsd: null, fuelGal: null });
    expect(e?.projectedProfitUsd).toBeNull();
    expect(e?.estMpg).toBeNull();
  });
});

describe('average speed and ETA', () => {
  it('is miles driven over hours since pickup; ETA is the miles left at that speed', () => {
    const e = liveEarnings({ ...base, loadMiles: 2_400, routeM: null, alongM: null });
    // clock mode: 3 h of 40 h → 180 mi done in 3 h = 60 mph; 2,220 mi left → 37 h
    expect(e?.avgMph).toBeCloseTo(60);
    expect(e?.milesLeft).toBeCloseTo(2_220);
    expect(e?.etaAt).toBeCloseTo(base.now + 37 * H, -3);
  });
  it('has no speed in the first minutes and falls back to the scheduled delivery', () => {
    const e = liveEarnings({ ...base, now: PICKUP + 60_000 });
    expect(e?.avgMph).toBeNull();
    expect(e?.etaAt).toBe(PICKUP + 40 * H);
  });
});
