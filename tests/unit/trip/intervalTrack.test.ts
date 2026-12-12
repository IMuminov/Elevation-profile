// Holes in the track where the truck stayed parked (the logger stops after power-off) are not missing track
// (owner, 2026-12-12: Friday read 94 % and 471 trip mi was flagged against "about 501" track miles).
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { fillupIntervals } from '../../../src/trip/intervals';
import { intervalTrack } from '../../../src/trip/intervalTrack';
import { buildSteps } from '../../../src/trip/steps';
import type { TrackPoint } from '../../../src/trip/types';

const HOUR = 3_600_000;
const M_PER_DEG_LNG = 111_320 * Math.cos((35 * Math.PI) / 180);
const T0 = Date.UTC(2026, 11, 11, 1, 30);
/** Eastbound at 25 m/s, a fix a second, from `from` for `s` seconds starting at `lng0`. */
function drive(from: number, s: number, lng0: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let i = 0; i < s; i++) out.push({ ts: from + i * 1000, lng: lng0 + (25 * i) / M_PER_DEG_LNG, lat: 35, altM: null, speedMps: 25, bearingDeg: 90, hAccM: 4, pressureHpa: null });
  return out;
}
const endLng = (pts: TrackPoint[]): number => pts[pts.length - 1]!.lng;
const fill = (id: string, ts: number, lng: number | null, o: Partial<Fillup> = {}): Fillup => ({
  id, gallons: 60, pricePerGal: 3.5, totalUsd: 210, retailPerGal: null, receiptNo: null, odometer: null,
  when: new Date(ts).toISOString(), whenIsNow: true, location: { lat: lng === null ? null : 35, lng, label: null }, addedAt: '', ...o,
});

// 5 h driving, 2 h parked with the logger stopped (no fixes), 5 h driving from the same spot; fill-ups at both ends
const leg1 = drive(T0, 5 * 3600, -110);
const leg2 = drive(T0 + 7 * HOUR, 5 * 3600, endLng(leg1));
const parkedDay = buildSteps([...leg1, ...leg2]);
const end = T0 + 12 * HOUR;

describe('intervalTrack', () => {
  it('a hole with the truck in the same place is parked', () => {
    const t = intervalTrack(parkedDay, T0, end, [-110, 35], [endLng(leg2), 35]);
    expect(t.parkedS).toBeCloseTo(2 * 3600, -1);
    expect(t.movedS).toBe(0);
  });
  it('a hole where the truck moved is counted with its straight-line distance', () => {
    const later = drive(T0 + 7 * HOUR, 3600, endLng(leg1) + 1); // 1° east ≈ 91 km away
    const t = intervalTrack(buildSteps([...leg1, ...later]), T0, T0 + 8 * HOUR, null, null);
    expect(t.parkedS).toBe(0);
    expect(t.movedS).toBeCloseTo(2 * 3600, -1);
    expect(t.movedM / 1000).toBeCloseTo(91.2, 0);
  });
  it('the time before the first fix is parked only when the fix is at the fill-up', () => {
    const late = buildSteps(drive(T0 + HOUR, 3600, -110));
    expect(intervalTrack(late, T0, T0 + 2 * HOUR, [-110, 35], null).parkedS).toBeCloseTo(3600, -1);
    expect(intervalTrack(late, T0, T0 + 2 * HOUR, [-105, 35], null).parkedS).toBe(0);
    expect(intervalTrack(late, T0, T0 + 2 * HOUR, null, null).parkedS).toBe(0);
  });
});

describe('fill-up interval over a day with a parked hole', () => {
  const miles = (10 * 3600 * 25) / 1609.344; // 559 mi driven
  const a = fill('a', T0, -110), b = (dash: number) => fill('b', end, endLng(leg2), { odometer: dash });
  it('reads full coverage and no mismatch when the trip miles match the track', () => {
    const [i] = fillupIntervals([a, b(miles * (34.5 / 33))], parkedDay, 'UTC');
    expect(i!.coverage).toBeGreaterThan(0.99);
    expect(i!.flags).toEqual([]);
    expect(i!.usable).toBe(true);
  });
  it('with trip miles the coverage is GPS miles ÷ trip miles, whatever the holes', () => {
    const [i] = fillupIntervals([a, { ...b(miles * (34.5 / 33) * 1.25), gallons: 100 }], parkedDay, 'UTC');
    expect(i!.coverage).toBeCloseTo(0.8, 2);
    expect(i!.flags.map((f) => f.kind)).toEqual(['low-coverage']);
  });
  it('without trip miles, a hole where the truck moved still lowers the coverage', () => {
    const moved = buildSteps([...leg1, ...drive(T0 + 7 * HOUR, 5 * 3600, endLng(leg1) + 1)]);
    const [i] = fillupIntervals([a, fill('b', end, null)], moved, 'UTC');
    expect(i!.coverage).toBeLessThan(0.9);
  });
});
