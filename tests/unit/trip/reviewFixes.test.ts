// Regression tests for the Trip review (2026-12-11): every case here was a confirmed wrong number before the fix.
import { describe, expect, it } from 'vitest';
import { LOADS_UI, TRIP } from '../../../src/config';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { FEATURES, featureVec, segmentWork } from '../../../src/trip/calibFeatures';
import { calibratedProfile, judge, select, type CalibRow } from '../../../src/trip/calibrate';
import { defaultCosts } from '../../../src/money/costs';
import { fillupInstant } from '../../../src/trip/fillupLink';
import { daysSoFar, loadInsights, loadSpans, weekInsights } from '../../../src/trip/insights';
import { fillupIntervals } from '../../../src/trip/intervals';
import { loadWindows, massLookup } from '../../../src/trip/loadMass';
import { buildMeasured, fuelScales } from '../../../src/trip/modelTotals';
import type { Step } from '../../../src/trip/steps';
import { zoneByDate, type DayData, type TripResult } from '../../../src/trip/tripData';
import type { SegmentModel, TripModelRun } from '../../../src/trip/tripModel';
import type { Stop } from '../../../src/trip/types';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { defaultTraceParams, RUNS, runSegment, type TraceSegment } from '../../../src/truck/simulation/drivenTrace';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 7, 6); // Monday 06:00 UTC
const prior = defaultProfile();
const params = defaultTraceParams(32);

const parts = (g: number) => ({ baseline: g * 0.7, terrain: g * 0.1, wind: g * 0.05, idle: 0, speed: g * 0.1, stopGo: g * 0.05, total: g });
/** Ten one-hour driving segments two hours apart, 100 km and 10 gal each. */
const segments = Array.from({ length: 10 }, (_, i): SegmentModel => ({
  startTs: T0 + i * 2 * H, endTs: T0 + i * 2 * H + H, mode: 'cruise', distanceM: 100_000, movingS: 3600, parts: parts(10), noWeather: false,
  work: { aeroJ: 0, rollJ: 0, climbJ: 0, kineticJ: 0, movingS: 3600, standingS: 0, coastS: 0, cutoffS: 0 }, massKind: 'loaded', gradeTotalM: 0, gradeMissingM: 0,
}));
const run: TripModelRun = { segments, gradeGapShare: 0, idleGalPerH: 0.7, capMph: 72, basis: 'b' };
const stop = (kind: Stop['kind'], loadId: string | undefined, a: number, b: number): Stop =>
  ({ startTs: a, endTs: b, lng: 0, lat: 0, kind, loadId, engine: 'off', engineSource: 'sensor', engineSpans: [], onS: 0, offS: (b - a) / 1000, unknownS: 0 }) as Stop;
const fill = (id: string, when: string, gallons: number, odometer: number | null = null): Fillup =>
  ({ id, gallons, pricePerGal: 4, totalUsd: gallons * 4, retailPerGal: 4, receiptNo: null, odometer, when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: when }) as unknown as Fillup;

function trip(stops: Stop[], intervals: TripResult['intervals'] = []): TripResult {
  return { range: [T0 - H, T0 + 20 * H], links: { stops }, days: [], intervals } as unknown as TripResult;
}

describe('cost per load', () => {
  // A: picked up before the first segment, delivered after the fifth. B: pickup not found, delivered after the ninth.
  const stops = [stop('pickup', 'A', T0 - 0.5 * H, T0), stop('delivery', 'A', T0 + 9 * H, T0 + 10 * H), stop('delivery', 'B', T0 + 17 * H, T0 + 18 * H)];
  const loads = [{ id: 'A', rate: 3000, loadNo: 'A' }, { id: 'B', rate: 3000, loadNo: 'B' }] as unknown as Load[];

  it('a load without a pickup starts at the previous delivery: two loads never share miles or fuel', () => {
    const L = loadInsights(run, trip(stops), [fill('f', '2026-12-07T05:00', 100)], loads, defaultCosts());
    const total = segments.reduce((t, s) => t + s.parts.total, 0);
    expect(L.reduce((t, l) => t + l.gal, 0)).toBeLessThanOrEqual(total + 1e-9); // was 140 of 100
    expect(L.find((l) => l.loadId === 'B')!.gal).toBeCloseTo(40, 9); // segments 5–8 only
    expect(loadSpans(trip(stops)).find((s) => s.loadId === 'B')!.flags[0]).toMatch(/previous delivery/);
  });

  it('the net takes off the company cut', () => {
    const [a] = loadInsights(run, trip(stops), [fill('f', '2026-12-07T05:00', 100)], loads, defaultCosts());
    expect(a!.cut).toBeCloseTo(3000 * LOADS_UI.companyCutPercent / 100, 9);
    expect(a!.net).toBeCloseTo(3000 - a!.cut! - (a!.fuel! + a!.def! + a!.tolls), 9);
  });
});

describe('fuel scaled to the measured fill-ups', () => {
  // a usable interval over the first five segments (50 modelled gal) that measured 60 gal
  const iv = { fromFillupId: 'a', toFillupId: 'b', fromTs: T0 - 0.5 * H, toTs: T0 + 9.5 * H, gallonsMeasured: 60, usable: true } as TripResult['intervals'][number];

  it('inside the interval the gallons are the measured ones; outside, the model; parts still add up', () => {
    const r = trip([], [iv]);
    const scales = fuelScales(run, r);
    expect(scales).toHaveLength(1);
    expect(scales[0]!.k).toBeCloseTo(1.2, 9);
    const w = buildMeasured('w', 'w', T0 - H, T0 + 20 * H, run, [], scales);
    expect(w.parts.total).toBeCloseTo(60 + 50, 9);
    expect(w.measuredShare).toBeCloseTo(60 / 110, 9);
    const p = w.parts;
    expect(p.baseline + p.terrain + p.wind + p.idle + p.speed + p.stopGo).toBeCloseTo(p.total, 9);
    expect(buildMeasured('x', 'x', T0 - H, T0 + 20 * H, run, [], []).parts.total).toBeCloseTo(100, 9); // no interval: the model
  });

  it('the week uses them, and fixed costs count the whole week once it is over', () => {
    const r = { ...trip([], [iv]), days: [{ day: { date: '2026-12-07' }, steps: [{ t0: T0 - H, t1: T0 + 20 * H }] }] } as unknown as TripResult;
    const c = { ...defaultCosts(), fixedWeekly: { truckPayment: 1400, insurance: 0, permits: 0, iftaFee: 0, other: 0 } };
    const [w] = weekInsights(run, r, [fill('f', '2026-12-07T05:00', 100)], [], c, '2026-12-20');
    expect(w!.gal).toBeCloseTo(110, 9);
    expect(w!.costs!.fixed).toBeCloseTo(1400, 9);
    expect(daysSoFar('2026-12-07', '2026-12-09')).toBe(3);
    expect(daysSoFar('2026-12-07', '2026-12-01')).toBe(1);
  });
});

describe('fill-ups', () => {
  it('a fill split over two receipts is one fill', () => {
    const steps: Step[] = [];
    // trip counter: b1 reads 600 since a; b2 reads the same 600 (not reset yet) or 0 (reset after the first pump)
    for (const second of [600.5, 0, null]) {
      const fills = [fill('a', '2026-12-07T08:00', 100, 900), fill('b1', '2026-12-08T08:00', 60, 600), fill('b2', '2026-12-08T08:10', 40, second)];
      const iv = fillupIntervals(fills, steps, 'America/Chicago');
      expect(iv).toHaveLength(1);
      expect(iv[0]).toMatchObject({ fromFillupId: 'a', toFillupId: 'b2', gallonsMeasured: 100 });
      expect(iv[0]!.milesOdometer).toBeCloseTo(600 * (33 / 34.5), 6);
      expect(iv[0]!.flags.map((f) => f.kind)).not.toContain('trip-miles-bad');
    }
    // only the second receipt has the reading: it is used unless it is the reset ~0
    const only = fillupIntervals([fill('a', '2026-12-07T08:00', 100), fill('b1', '2026-12-08T08:00', 60), fill('b2', '2026-12-08T08:10', 40, 600)], steps, 'UTC');
    expect(only[0]!.milesOdometer).toBeCloseTo(600 * (33 / 34.5), 6);
  });

  it('each fill-up is read in the zone of its own day', () => {
    const day = (date: string, tz: string) => ({ day: { date, tz } }) as unknown as DayData;
    const zone = zoneByDate([day('2026-12-01', 'America/Chicago'), day('2026-12-02', 'America/Denver')])!;
    const f = { when: '2026-12-02T14:00', whenIsNow: false };
    expect(fillupInstant(f, zone)!.ts).toBe(Date.UTC(2026, 11, 2, 21)); // 14:00 MST
    expect(fillupInstant({ when: '2026-12-01T14:00', whenIsNow: false }, zone)!.ts).toBe(Date.UTC(2026, 11, 1, 20)); // 14:00 CST
    expect(zone('2026-12-05')).toBe('America/Denver'); // nearest recorded day
  });
});

describe('calibration', () => {
  const seg = (v: (i: number) => number, grade = 0, n = 600): TraceSegment => {
    const dt = new Float64Array(n).fill(1), v0 = new Float64Array(n), v1 = new Float64Array(n), g = new Float64Array(n).fill(grade);
    for (let i = 0; i < n; i++) { v0[i] = v(i); v1[i] = v(i + 1); }
    return { mode: 'cruise', dt, v0, v1, grade: g, moving: new Uint8Array(n).fill(1), headMps: 0, crossMps: 0, rho: 1.225, wet: false, massKg: 24_948 };
  };
  const cases = { descent: seg(() => 27, -0.05), gpsSpike: seg((i) => (i % 50 === 25 ? 40 : 28)), city: seg((i) => 8 + 8 * Math.sin(i / 10)), flat: seg(() => 29) };

  it('features at θ = 1 equal the model exactly, on descents and GPS spikes too', () => {
    for (const [k, s] of Object.entries(cases)) {
      const x = featureVec(segmentWork(s, prior, 24_948, params), 0, prior);
      expect(x.reduce((t, v) => t + v, 0), k).toBeCloseTo(runSegment(s, prior, RUNS[0]!, params), 9);
    }
  });

  it('the calibrated profile reproduces θ·x when no value hits a limit (idle off its prior included)', () => {
    for (const th of [[1, 1, 1, 1, 0.6, 1], [1, 1, 1, 1, 1.2, 1.1], [1, 1, 1, 1, 1, 0.8], [1.1, 0.9, 1.05, 1.1, 0.8, 1]]) {
      const cal = calibratedProfile(prior, th);
      expect(cal.clamped, th.join()).toEqual([]);
      for (const [k, s] of Object.entries(cases)) {
        const want = th.reduce((t, v, i) => t + v * featureVec(segmentWork(s, prior, 24_948, params), 0, prior)[i]!, 0);
        const got = runSegment(s, cal.profile, RUNS[0]!, params);
        // a fast descent burns nothing in gear (fuel cut-off, model audit M6): both sides are 0 there
        if (want < 1e-9) expect(got, `${th.join()} ${k}`).toBeLessThan(1e-9);
        else expect(Math.abs(got / want - 1), `${th.join()} ${k}`).toBeLessThan(0.005);
      }
    }
  });

  it('a value held at a physical limit is named', () => {
    expect(calibratedProfile(prior, [1, 1, 1.2, 1, 1, 1]).clamped).toContain('kinetic'); // rotating mass would go below 0
    expect(calibratedProfile(prior, [1, 1, 1, 1, 1.5, 1]).clamped).toContain('move'); // idle above the rolling base fuel
  });

  const row = (over: Partial<CalibRow> = {}): CalibRow => ({
    key: 'a>b', fromTs: 0, toTs: 10, measuredGal: 100, x: [40, 30, 10, 5, 5, 10], miles: 600, usable: true,
    gradeGapShare: 0, noWeatherShare: 0, massKnownShare: 1, assumedCargoShare: 0, unknownIdleGal: 0, basis: 'b', savedAt: 1, ...over,
  });

  it('an interval with an assumed cargo weight or much unknown engine time is not good', () => {
    expect(judge(row()).good).toBe(true);
    expect(judge(row({ assumedCargoShare: 0.5 })).reasons.join()).toMatch(/weight could not be read/);
    expect(judge(row({ unknownIdleGal: 100 * TRIP.calib.maxUnknownIdleShare * 2 })).reasons.join()).toMatch(/engine state/);
  });

  it('overlapping rows (a fill-up removed or re-timed since) count once: the newest', () => {
    const rows = [row({ key: "b'>c", fromTs: 10, toTs: 20, savedAt: 1 }), row({ key: 'b>c', fromTs: 9, toTs: 20, savedAt: 2 }), row({ key: 'a>b', fromTs: 0, toTs: 9, savedAt: 2 })];
    const { good, status } = select(rows, 'b');
    expect(good.map((r) => r.key).sort()).toEqual(['a>b', 'b>c']);
    expect(status.supersededCount).toBe(1);
    expect(FEATURES).toHaveLength(6);
  });

  it('a load not matched to the track makes its time "unknown", not empty (deadhead)', () => {
    const stops = [stop('pickup', 'L1', 1000, 2000), stop('delivery', 'L1', 3000, 3500)];
    const w = loadWindows(stops, [{ loadId: 'L1', cargoLb: 40000 }, { loadId: 'L2', cargoLb: 40000, appt: [5000, 9000] }], 0, 10000);
    const at = massLookup(w, 25000, true);
    expect(at(2500).kind).toBe('loaded');
    expect(at(4000).kind).toBe('deadhead');
    expect(at(6000)).toEqual({ massKg: 25000, kind: 'unknown' });
  });
});
