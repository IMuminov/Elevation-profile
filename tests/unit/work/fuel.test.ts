// §4.4 and §4.3: fuel from the fill-ups around the trip. The worked example to the cent; I2 on the fixture; a partial
// fill; a trip inside one interval and over three; a gap over a Monday; the open stretch pending; idle; a week's fuel.
import { describe, expect, it } from 'vitest';
import { TRIP } from '../../../src/config';
import type { Fillup } from '../../../src/fuel/fillups';
import { allocate, milesTier, slicesOf, splitInterval, timeTier, type FuelPlan, type FuelSpan, type Slice } from '../../../src/work/fuelAlloc';
import { idleNoGps, shareOffTrack } from '../../../src/work/idleAlloc';
import { fuelTimeline } from '../../../src/work/intervals';
import { buildWork, type WorkInput } from '../../../src/work/model';
import { fillupNote, openStretchNote } from '../../../src/work/weekFuel';
import { FIXTURE, Z } from './helpers';

const H = 3_600_000;
const plan: FuelPlan = { mpg: 6.7, idleGalPerH: 0.8, runMph: 55 };
const cents = (n: number): number => Math.round(n * 100) / 100;

/** A made-up full fill-up at an Eastern wall-clock time. */
function fill(id: string, when: string, gallons: number, totalUsd: number, extra: Partial<Fillup> = {}): Fillup {
  return {
    id, gallons, pricePerGal: totalUsd / gallons, totalUsd, retailPerGal: null, receiptNo: null, odometer: null, engineMinutes: null,
    tz: 'America/New_York', when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: `${when}:00Z`, ...extra,
  };
}
const span = (id: string, start: string, end: string, miles: number | null, from = start, to = end): FuelSpan =>
  ({ id, startTs: Z(start), endTs: Z(end), miles, milesFromTs: Z(from), milesToTs: Z(to) });

describe('the example of §4.4, to the cent', () => {
  const slices: Slice[] = [
    { spanId: 'A', startTs: 0, endTs: 1, miles: 400, idleS: 2 * 3600 },
    { spanId: 'gap', startTs: 1, endTs: 2, miles: 100, idleS: 3600 },
    { spanId: 'B', startTs: 2, endTs: 3, miles: 304, idleS: 0 },
  ];
  it('tier miles: A 60.10 gal $228.38, between loads 15.42 gal $58.58, B 44.48 gal $169.04', () => {
    const r = splitInterval(120, 456, slices, [milesTier(plan)]);
    expect(r.method).toBe('miles');
    expect(r.gal.map(cents)).toEqual([60.1, 15.42, 44.48]);
    expect(r.usd.map(cents)).toEqual([228.38, 58.58, 169.04]);
    expect(r.gal.reduce((t, x) => t + x, 0)).toBeCloseTo(120, 9);
    expect(r.usd.reduce((t, x) => t + x, 0)).toBeCloseTo(456, 9);
  });
  it('falls to time when a slice has no miles; to time when nothing weighs (W = 0)', () => {
    const r = splitInterval(120, 456, [{ ...slices[0]!, miles: null }, slices[1]!, slices[2]!], [milesTier(plan)]);
    expect(r.method).toBe('time');
    expect(r.gal).toEqual([40, 40, 40]);
    const z = splitInterval(10, 40, slices.map((s) => ({ ...s, miles: 0, idleS: 0 })), [milesTier(plan)]);
    expect(z.method).toBe('time');
    expect(timeTier.weigh(slices[0]!)).toBe(0.001);
  });
});

describe('slices of an interval', () => {
  it('a trip cut by an interval\'s edge gets its miles by time over its loaded phase only', () => {
    // pickup 06–08, loaded 08–18 (500 mi), delivery 18–20; the interval ends at 13:00
    const t = span('T', '2026-11-10T06:00:00Z', '2026-11-10T20:00:00Z', 500, '2026-11-10T08:00:00Z', '2026-11-10T18:00:00Z');
    const [a] = slicesOf([t], null, Z('2026-11-10T13:00:00Z'));
    const [b] = slicesOf([t], Z('2026-11-10T13:00:00Z'), null);
    expect(a!.miles).toBeCloseTo(250, 9);
    expect(b!.miles).toBeCloseTo(250, 9);
    // the pickup alone holds no miles
    expect(slicesOf([t], null, Z('2026-11-10T08:00:00Z'))[0]!.miles).toBe(0);
  });
  it('by the GPS miles when the track gives them', () => {
    const t = span('T', '2026-11-10T08:00:00Z', '2026-11-10T18:00:00Z', 500);
    const gps = (from: number, to: number) => ({ miles: from < Z('2026-11-10T13:00:00Z') && to <= Z('2026-11-10T13:00:00Z') ? 400 : 520, coverage: 1 });
    expect(slicesOf([t], null, Z('2026-11-10T13:00:00Z'), gps)[0]!.miles).toBeCloseTo(500 * 400 / 520, 9);
  });
});

describe('allocate over fill-ups', () => {
  const f0 = fill('f0', '2026-11-09T06:00', 150, 570);
  const f1 = fill('f1', '2026-11-10T06:00', 100, 380, { odometer: 640 });
  const f2 = fill('f2', '2026-11-12T06:00', 90, 351, { odometer: 600 });
  const f3 = fill('f3', '2026-11-13T06:00', 80, 312, { odometer: 520 });
  const zone = 'America/New_York';

  it('a trip inside one interval: the interval shared with the gaps around it; I2', () => {
    const tl = fuelTimeline([f0, f1], zone);
    const spans = [
      span('g0', '2026-11-09T12:00:00Z', '2026-11-09T14:00:00Z', 50),
      span('T', '2026-11-09T14:00:00Z', '2026-11-09T22:00:00Z', 400),
      span('g1', '2026-11-09T22:00:00Z', '2026-11-10T09:00:00Z', 50),
    ];
    const r = allocate(tl, spans, plan);
    expect(r.intervals).toHaveLength(1);
    const k = r.intervals[0]!;
    expect(k.method).toBe('miles');
    expect(k.slices.reduce((t, s) => t + s.gal, 0)).toBeCloseTo(100, 6);
    expect(k.slices.reduce((t, s) => t + s.usd, 0)).toBeCloseTo(380, 6);
    const T = r.spans.get('T')!.fuel;
    expect(T.gal).toBeCloseTo(80, 9);
    expect(T.usd).toBeCloseTo(304, 9);
    expect(T.measuredShare).toBe(1);
    expect(T.intervalIds).toEqual(['f0>f1']);
    expect(r.spans.get('T')!.fillupIds).toEqual(['f1']);
  });

  it('a trip over three intervals takes a slice of each', () => {
    const tl = fuelTimeline([f0, f1, f2, f3], zone);
    const T = span('T', '2026-11-09T12:00:00Z', '2026-11-13T12:00:00Z', 1000);
    const r = allocate(tl, [T], plan);
    const s = r.spans.get('T')!;
    expect(s.fuel.intervalIds).toEqual(['f0>f1', 'f1>f2', 'f2>f3']);
    // only the trip is in those intervals, so it gets all their gallons; the open stretch after f3 is pending
    expect(s.fuel.gal! - s.fuel.pendingGal).toBeCloseTo(100 + 90 + 80, 9);
    expect(s.fuel.pendingGal).toBeGreaterThan(0);
    expect(s.fillupIds).toEqual(['f1', 'f2', 'f3']);
  });

  it('a partial fill-up is folded: its gallons and dollars are in the interval it is in', () => {
    const part = fill('p', '2026-11-11T06:00', 30, 117, { partial: true });
    const tl = fuelTimeline([f1, part, f2], zone);
    expect(tl.closed).toHaveLength(1);
    expect([tl.closed[0]!.gal, tl.closed[0]!.usd, tl.closed[0]!.fillupIds]).toEqual([120, 468, ['p', 'f2']]);
  });

  it('a gap over a Monday inside one interval: both pieces share it, by their miles', () => {
    // Sunday 2026-11-15 20:00 to Monday 04:00 Eastern; the pieces split at Monday 00:00 Eastern (05:00Z)
    const tl = fuelTimeline([fill('a', '2026-11-15T12:00', 100, 380), fill('b', '2026-11-16T12:00', 60, 228)], zone);
    const pieces = [span('p1', '2026-11-16T01:00:00Z', '2026-11-16T05:00:00Z', 40), span('p2', '2026-11-16T05:00:00Z', '2026-11-16T09:00:00Z', 20)];
    const r = allocate(tl, pieces, plan);
    expect(r.spans.get('p1')!.fuel.gal).toBeCloseTo(40, 9);
    expect(r.spans.get('p2')!.fuel.gal).toBeCloseTo(20, 9);
    expect(r.spans.get('p1')!.fuel.usd! + r.spans.get('p2')!.fuel.usd!).toBeCloseTo(228, 9);
  });

  it('the open stretch is pending, at the newest fill-up\'s price; before the first fill-up is an estimate', () => {
    const tl = fuelTimeline([f1], zone);
    expect(tl.closed).toHaveLength(0);
    const r = allocate(tl, [span('T', '2026-11-10T02:00:00Z', '2026-11-10T22:00:00Z', 670)], plan);
    const fu = r.spans.get('T')!.fuel;
    // f1 is at 11:00Z: 9 h of the trip before it (an estimate), 11 h after (pending); miles by time over the whole span
    expect(fu.pendingGal).toBeCloseTo((670 * 11 / 20) / 6.7, 9);
    expect(fu.pendingUsd).toBeCloseTo(fu.pendingGal * 3.8, 9);
    expect(fu.gal).toBeCloseTo(100, 9);
    expect(fu.measuredShare).toBe(0);
    expect(fu.method).toBe('estimate');
  });

  it('without fill-ups everything is an estimate with no price: gallons, but no dollars', () => {
    const fu = allocate(fuelTimeline([], zone), [span('T', '2026-11-10T02:00:00Z', '2026-11-10T22:00:00Z', 670)], plan).spans.get('T')!.fuel;
    expect(fu.gal).toBeCloseTo(100, 9);
    expect(fu.usd).toBeNull();
  });

  it('a span with no miles in the open stretch has no gallons (missing is not zero)', () => {
    const fu = allocate(fuelTimeline([f1], zone), [span('T', '2026-11-10T12:00:00Z', '2026-11-10T22:00:00Z', null)], plan).spans.get('T')!.fuel;
    expect(fu.gal).toBeNull();
    expect(fu.usd).toBeNull();
  });
});

describe('idle (§4.3)', () => {
  const sl = [{ startTs: 0, endTs: 3 * H }, { startTs: 3 * H, endTs: 4 * H }];
  it('no GPS: engine hours − miles at the running speed, by elapsed time', () => {
    // 20 h of engine, 990 mi at 55 mph = 18 h driving: 2 h of idle, 1.5 h and 0.5 h
    expect(idleNoGps(1200, 990, 55, sl)).toEqual([5400, 1800]);
    expect(idleNoGps(null, 990, 55, sl)).toEqual([null, null]);
    expect(idleNoGps(600, 990, 55, sl)).toEqual([0, 0]);
  });
  it('off the track: by unrecorded plus engine-unknown seconds, else by elapsed time', () => {
    expect(shareOffTrack(3600, [{ ...sl[0]!, unrecordedS: 100, unknownS: 200 }, { ...sl[1]!, unrecordedS: 0, unknownS: 100 }])).toEqual([2700, 900]);
    expect(shareOffTrack(4000, sl)).toEqual([3000, 1000]);
  });
  it('the interval\'s idle lands on its slices and weighs in the miles tier', () => {
    const tl = fuelTimeline([fill('a', '2026-11-09T00:00', 100, 380), fill('b', '2026-11-10T00:00', 100, 380, { odometer: 990, engineMinutes: 1200 })], 'America/New_York');
    const r = allocate(tl, [span('T', '2026-11-09T05:00:00Z', '2026-11-10T05:00:00Z', 990)], plan);
    const fu = r.spans.get('T')!.fuel;
    // the dash's 990 trip miles in ground miles, at 55 mph
    const idleS = 1200 * 60 - ((990 * TRIP.link.groundMilesPerDashMile) / 55) * 3600;
    expect(fu.idleS).toBeCloseTo(idleS, 6);
    expect(fu.idleGal).toBeCloseTo((idleS / 3600) * 0.8, 9);
    expect(fu.idleUsd).toBeCloseTo(fu.idleGal! * 3.8, 9);
  });
});

describe('the fuel of the work model (fixture)', () => {
  const input = (over: Partial<WorkInput> = {}): WorkInput => ({
    loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {},
    stops: FIXTURE.stops, now: FIXTURE.now, fuelPlan: plan, ...over,
  });
  const m = buildWork(input());

  it('I2: every closed interval\'s gallons and dollars are given out in full', () => {
    expect(m.intervals.length).toBeGreaterThan(0);
    for (const k of m.intervals) {
      expect(k.slices.length).toBeGreaterThan(0);
      expect(Math.abs(k.slices.reduce((t, s) => t + s.gal, 0) - k.gal)).toBeLessThan(1e-6);
      expect(Math.abs(k.slices.reduce((t, s) => t + s.usd, 0) - k.usd)).toBeLessThan(1e-6);
    }
    // and nothing else is measured: Σ measured over trips and pieces = Σ over the intervals
    const measured = [...m.trips.map((t) => t.fuel), ...m.gaps.flatMap((g) => g.pieces.map((p) => p.fuel))]
      .reduce((t, f) => t + (f.gal ?? 0) * f.measuredShare, 0);
    expect(measured).toBeCloseTo(m.intervals.reduce((t, k) => t + k.gal, 0), 6);
  });

  it('every trip under way or done and every gap piece has gallons, dollars, measuredShare and method', () => {
    const shares = [...m.trips.filter((t) => t.status !== 'booked').map((t) => t.fuel), ...m.gaps.flatMap((g) => g.pieces.map((p) => p.fuel))];
    expect(shares.length).toBeGreaterThan(8);
    for (const f of shares) {
      expect(f.gal).not.toBeNull();
      expect(f.usd).not.toBeNull();
      expect(f.measuredShare).toBeGreaterThanOrEqual(0);
      expect(f.measuredShare).toBeLessThanOrEqual(1);
      expect(f.method).not.toBeNull();
    }
    // a booked trip has burned nothing yet: no figure
    expect(m.trips.find((t) => t.status === 'booked')!.fuel.gal).toBeNull();
  });

  it('the newest stretch is pending; trip MPG on closed trips', () => {
    const pending = [...m.trips.map((t) => t.fuel), ...m.gaps.flatMap((g) => g.pieces.map((p) => p.fuel))].reduce((t, f) => t + f.pendingGal, 0);
    expect(pending).toBeGreaterThan(0);
    const closed = m.trips.filter((t) => t.status === 'closed' && t.fuel.gal! > 0);
    for (const t of closed) expect(t.fuel.mpg).toBeCloseTo(t.miles.loaded!.v / t.fuel.gal!, 9);
  });

  it('a week\'s fuel: bought by day, burned = on loads + between loads, tank delta, MPG of the intervals ending in it', () => {
    for (const w of m.weeks) {
      const bought = FIXTURE.fillups.filter((f) => w.fuel.fillupIds.includes(f.id));
      expect(w.fuel.boughtGal).toBeCloseTo(bought.reduce((t, f) => t + f.gallons, 0), 9);
      if (w.fuel.burnedGal === null) continue;
      const loads = w.trips.filter((t) => t.status !== 'booked').reduce((t, x) => t + x.fuel.gal!, 0);
      expect(w.fuel.burnedGal).toBeCloseTo(loads + (w.between.fuelGal ?? 0), 9);
      expect(w.fuel.tankDeltaUsd).toBeCloseTo(w.fuel.boughtUsd - w.fuel.burnedUsd!, 9);
    }
    const nov16 = m.weeks.find((w) => w.key === '2026-11-16')!;
    // F5 (Nov 16, 790 dash mi / 120 gal) and F6 (Nov 19, 750 dash mi / 115 gal) end in it; MPG on ground miles
    expect(nov16.fuel.mpg).toEqual({ v: ((790 + 750) * TRIP.link.groundMilesPerDashMile) / (120 + 115), src: 'fillups', est: false });
  });
});

describe('the tank warnings (§4.4)', () => {
  it('a fill-up above the tank\'s most; an open stretch above the tank', () => {
    const tank = { fullGal: 230, belowEGal: 55, maxFillGal: 260, readings: 2 };
    expect(fillupNote(fill('x', '2026-11-10T06:00', 240, 800), tank)).toBeNull(); // within the model's doubt
    expect(fillupNote(fill('x', '2026-11-10T06:00', 270, 800), tank)?.text).toMatch(/more than the tank holds/);
    expect(fillupNote(fill('x', '2026-11-10T06:00', 120, 456), tank)).toBeNull();
    expect(openStretchNote(231, tank)?.fix).toMatch(/fill-up is probably missing/);
    expect(openStretchNote(230, tank)).toBeNull();
  });
  it('the open-stretch warning lands on the current week (an MPG low enough that ~550 mi since the last fill-up overflow the tank)', () => {
    const now = Z('2026-12-20T12:00:00Z');
    const m = buildWork({ loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops: FIXTURE.stops, now, fuelPlan: { ...plan, mpg: 2 } });
    const current = m.weeks.find((w) => w.status === 'current')!;
    expect(current.fuel.notes.some((n) => /fill-up is probably missing/.test(n.fix ?? ''))).toBe(true);
  });
});
