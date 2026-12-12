import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { fillupIntervals } from '../../../src/trip/intervals';
import { joinStops } from '../../../src/trip/joinStops';
import { linkTrip } from '../../../src/trip/link';
import { buildSteps } from '../../../src/trip/steps';
import type { LoadPlaces } from '../../../src/trip/loadLink';
import type { Stop, TrackPoint } from '../../../src/trip/types';

const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
const MIN = 60_000, HOUR = 3_600_000;
const M_PER_DEG_LNG = 111_320 * Math.cos((35 * Math.PI) / 180);

const stop = (startTs: number, endTs: number, lng: number, o: Partial<Stop> = {}): Stop => ({
  startTs, endTs, lng, lat: 35, kind: 'unknown', engine: 'on', engineSource: 'sensor', engineSpans: [{ startTs, endTs, state: 'on' }],
  onS: (endTs - startTs) / 1000, offS: 0, unknownS: 0, ...o,
});
const fill = (id: string, whenUtc: string, o: Partial<Fillup> = {}): Fillup => ({
  id, gallons: 100, pricePerGal: 3.5, totalUsd: 350, retailPerGal: null, receiptNo: null, odometer: null,
  when: whenUtc, whenIsNow: true, location: { lat: 35, lng: -101, label: null }, addedAt: '', ...o,
});
const iso = (ts: number): string => new Date(ts).toISOString();

/** A straight eastbound track at 30 m/s from ts for `seconds`, one fix a second. */
function drive(from: number, seconds: number, lng0 = -102): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let i = 0; i < seconds; i++) out.push({ ts: from + i * 1000, lng: lng0 + (30 * i) / M_PER_DEG_LNG, lat: 35, altM: null, speedMps: 30, bearingDeg: 90, hAccM: 4, pressureHpa: null });
  return out;
}
const noLoads: LoadPlaces[] = [];

describe('fill-up ↔ stop', () => {
  const fuelStop = stop(T0 + 10 * MIN, T0 + 35 * MIN, -101);
  it('links a stop overlapping the time at the place and marks it fuel', () => {
    const r = linkTrip({ stops: [fuelStop], steps: [], fillups: [fill('f1', iso(T0 + 20 * MIN))], loads: noLoads, tz: 'UTC' });
    expect(r.stops[0]).toMatchObject({ kind: 'fuel', fillupId: 'f1' });
    expect(r.flags).toHaveLength(0);
  });
  it('accepts ±30 min but not a stop far away in place', () => {
    const near = linkTrip({ stops: [fuelStop], steps: [], fillups: [fill('f1', iso(T0 + 60 * MIN))], loads: noLoads, tz: 'UTC' });
    expect(near.stops[0]!.fillupId).toBe('f1'); // 25 min after the stop ended
    const far = linkTrip({ stops: [stop(T0, T0 + 30 * MIN, -100.9)], steps: [], fillups: [fill('f1', iso(T0 + 10 * MIN))], loads: noLoads, tz: 'UTC' });
    expect(far.stops[0]!.fillupId).toBeUndefined();
  });
  it('reads a typed time in the given zone (no zone in the bot)', () => {
    const f = fill('f1', '2026-12-10T06:20', { whenIsNow: false }); // 06:20 in Chicago = 12:20 UTC
    const r = linkTrip({ stops: [fuelStop], steps: [], fillups: [f], loads: noLoads, tz: 'America/Chicago' });
    expect(r.stops[0]!.fillupId).toBe('f1');
  });
  it('flags a fill-up with no stop while the track covers that time', () => {
    const steps = buildSteps(drive(T0, 3600));
    const r = linkTrip({ stops: [], steps, fillups: [fill('f1', iso(T0 + 30 * MIN))], loads: noLoads, tz: 'UTC' });
    expect(r.flags.map((f) => f.kind)).toEqual(['fillup-no-stop']);
    const none = linkTrip({ stops: [], steps: [], fillups: [fill('f1', iso(T0 + 30 * MIN))], loads: noLoads, tz: 'UTC' });
    expect(none.flags).toHaveLength(0); // no track, nothing to check
  });
  it('flags a fuel-looking stop at a past fill-up place with no fill-up', () => {
    const s = stop(T0 + 5 * HOUR, T0 + 5 * HOUR + 20 * MIN, -101);
    const r = linkTrip({ stops: [s], steps: [], fillups: [fill('old', iso(T0 - 48 * HOUR))], loads: noLoads, tz: 'UTC' });
    expect(r.flags.map((f) => f.kind)).toEqual(['unlogged-fillup']);
    const short = linkTrip({ stops: [stop(T0, T0 + 5 * MIN, -101)], steps: [], fillups: [fill('old', iso(T0 - 48 * HOUR))], loads: noLoads, tz: 'UTC' });
    expect(short.flags).toHaveLength(0);
  });
});

describe('load ↔ stops and detention', () => {
  const place = (lng: number, from: number, to: number, label: string) => ({ at: [lng, 35] as [number, number], fromTs: from, toTs: to, label, tz: 'UTC' });
  const load: LoadPlaces = { loadId: 'L1', loadNo: '123', pickup: place(-100, T0, T0 + 2 * HOUR, 'Dallas, TX'), delivery: place(-95, T0 + 20 * HOUR, T0 + 22 * HOUR, 'Tulsa, OK') };
  it('picks the stop nearest in place and time, and computes detention beyond 2 h', () => {
    const stops = [
      stop(T0 - 30 * HOUR, T0 - 29 * HOUR, -100), // right place, a day early: too far in time
      stop(T0 + 30 * MIN, T0 + 4 * HOUR, -100.01),
      stop(T0 + 21 * HOUR, T0 + 22 * HOUR, -95),
    ];
    const r = linkTrip({ stops, steps: [], fillups: [], loads: [load], tz: 'UTC' });
    expect(r.stops.map((s) => s.kind)).toEqual(['unknown', 'pickup', 'delivery']);
    expect(r.stops[1]!.loadId).toBe('L1');
    const d = r.detentions.find((x) => x.kind === 'pickup')!;
    expect(d.onSiteS).toBe(3.5 * 3600);
    expect(d.detentionS).toBe(1.5 * 3600);
    expect(d.text).toContain('Detention: 1 h 30 min');
    expect(d.text).toContain('load 123');
    expect(r.detentions.find((x) => x.kind === 'delivery')!.detentionS).toBe(0);
  });
  it('reports a place with no stop as unmatched', () => {
    const r = linkTrip({ stops: [], steps: [], fillups: [], loads: [load], tz: 'UTC' });
    expect(r.unmatchedLoads).toHaveLength(2);
  });
  it('joins a stop cut at midnight before detention', () => {
    const a = stop(T0, T0 + 3 * HOUR, -100), b = stop(T0 + 3 * HOUR + 30_000, T0 + 6 * HOUR, -100);
    expect(joinStops([b, a])).toHaveLength(1);
    const r = linkTrip({ stops: [a, b], steps: [], fillups: [], loads: [load], tz: 'UTC' });
    expect(r.detentions[0]!.onSiteS).toBeCloseTo(6 * 3600, -1);
  });
});

describe('fill-up intervals', () => {
  // 3 h of driving at 30 m/s = 324 km = 201.3 mi
  const steps = buildSteps(drive(T0, 3 * 3600));
  const a = fill('a', iso(T0), { odometer: 950 }); // its own trip reading belongs to the interval before it
  const mk = (odo: number, gal: number, whenOffset = 3 * HOUR) => fill('b', iso(T0 + whenOffset), { odometer: odo, gallons: gal });
  it('measures MPG on ground miles from the trip counter, with GPS agreeing', () => {
    // trip dash miles 211 → ground 201.8
    const [i] = fillupIntervals([a, mk(211, 26)], steps, 'UTC');
    expect(i!.milesOdometer).toBeCloseTo(211 * (33 / 34.5), 3);
    expect(i!.milesGps!).toBeGreaterThan(200);
    expect(i!.coverage).toBeGreaterThan(0.99);
    expect(i!.mpg).toBeCloseTo(i!.milesOdometer! / 26, 6);
    expect(i!.mpgSource).toBe('odometer');
    expect(i!.flags).toHaveLength(0);
    expect(i!.usable).toBe(true);
  });
  it('takes trip miles as fact: more of them than track is low coverage, not a bad reading', () => {
    const [i] = fillupIntervals([a, mk(260, 30)], steps, 'UTC');
    expect(i!.flags.map((f) => f.kind)).toEqual(['low-coverage']);
    expect(i!.coverage).toBeCloseTo(i!.milesGps! / (260 * (33 / 34.5)), 6);
    expect(i!.mpgSource).toBe('odometer');
    expect(i!.mpg).toBeCloseTo((260 * (33 / 34.5)) / 30, 6);
    expect(i!.usable).toBe(false);
  });
  it('flags more track than trip miles by more than 5 % (a fill-up not logged)', () => {
    const [i] = fillupIntervals([a, mk(180, 22)], steps, 'UTC');
    expect(i!.flags.map((f) => f.kind)).toContain('odo-gps-mismatch');
    expect(i!.coverage).toBe(1);
    expect(i!.usable).toBe(false);
  });
  it('flags MPG outside 4.5–11 (an unlogged fill-up hides in it)', () => {
    const low = fillupIntervals([a, mk(211, 60)], steps, 'UTC')[0]!;
    expect(low.flags.map((f) => f.kind)).toContain('mpg-low');
    const high = fillupIntervals([a, mk(211, 12)], steps, 'UTC')[0]!;
    expect(high.flags.map((f) => f.kind)).toContain('mpg-high');
    expect(low.usable || high.usable).toBe(false);
  });
  it('shows low coverage but keeps it out of calibration', () => {
    const half = buildSteps(drive(T0, 3600));
    const i = fillupIntervals([a, mk(211, 26)], half, 'UTC')[0]!;
    expect(i.coverage).toBeCloseTo(1 / 3, 1);
    expect(i.flags.map((f) => f.kind)).toContain('low-coverage');
    expect(i.usable).toBe(false);
    expect(i.mpg).not.toBeNull(); // the trip miles still give a measurement
  });
  it('uses GPS miles when there is no trip miles and coverage is good; marks date-only as approximate', () => {
    const i = fillupIntervals([fill('a', iso(T0)), fill('b', iso(T0 + 3 * HOUR))], steps, 'UTC')[0]!;
    expect(i.mpgSource).toBe('gps');
    const d = fillupIntervals([fill('a', '2026-12-10', { whenIsNow: false }), fill('b', '2026-12-11', { whenIsNow: false })], steps, 'UTC')[0]!;
    expect(d.flags.map((f) => f.kind)).toContain('time-approximate');
    expect(d.usable).toBe(false);
  });
  it('reads the later fill-up alone: a smaller reading than the earlier one is fine (the counter was reset)', () => {
    const i = fillupIntervals([fill('a', iso(T0), { odometer: 1200 }), mk(211, 26)], steps, 'UTC')[0]!;
    expect(i.milesOdometer).toBeCloseTo(211 * (33 / 34.5), 3);
    expect(i.flags).toHaveLength(0);
    expect(fillupIntervals([fill('a', iso(T0)), mk(211, 26)], steps, 'UTC')[0]!.mpgSource).toBe('odometer'); // the earlier one needs no reading
  });
  it('a zero trip reading falls back to GPS; a large one is taken as entered (never doubted)', () => {
    const zero = fillupIntervals([a, mk(0, 26)], steps, 'UTC')[0]!;
    expect(zero.flags.map((f) => f.kind)).toContain('trip-miles-bad');
    expect(zero.mpgSource).toBe('gps');
    const big = fillupIntervals([a, mk(812_345, 26)], steps, 'UTC')[0]!;
    expect(big.flags.map((f) => f.kind)).not.toContain('trip-miles-bad');
    expect(big.mpgSource).toBe('odometer');
    expect(big.flags.map((f) => f.kind)).toContain('mpg-high'); // out of the ordinary: points at a fill-up not logged
    expect(big.usable).toBe(false);
  });
});
