import { describe, expect, it } from 'vitest';
import { extrapolateAlong, liveEarnings, type EarningsInput } from '../../../src/today/earnings';

const MI = 1609.344;
const H = 3_600_000;
const PICKUP = Date.parse('2026-12-09T14:00:00Z');
// $10,000 for 2,000 route miles, 12% cut, $1,600 of fuel, 40 hours from pickup to delivery
const base: EarningsInput = {
  rate: 10_000, cutPercent: 12, fuelUsd: 1_600, pickupAt: PICKUP, deliveryAt: PICKUP + 40 * H, now: PICKUP + 3 * H,
  routeM: 2_000 * MI, alongM: 200 * MI, boardMiles: 1_950,
};

describe('liveEarnings', () => {
  it('counts by the route: net over the route miles, times the miles done', () => {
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
  it('without the tracker: counts by the clock, with the map route (else the board miles) for $/mi', () => {
    const e = liveEarnings({ ...base, alongM: null, now: PICKUP + 10 * H });
    expect(e?.source).toBe('clock');
    expect(e?.fraction).toBeCloseTo(0.25);
    expect(e?.earnedUsd).toBeCloseTo(2_200);
    expect(e?.perMile).toBeCloseTo(4.4);
    expect(liveEarnings({ ...base, alongM: null, routeM: null })?.perMile).toBeCloseTo(8_800 / 1_950);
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
