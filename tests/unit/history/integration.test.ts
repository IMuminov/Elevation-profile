import { expect, it } from 'vitest';
import { curveAt, progress } from '../../../src/history/alignment';
import { corridorCells, directionalOverlap, motionRuns } from '../../../src/history/derive';
import { indexLocalDays } from '../../../src/history/importLocal';
import { pairedMetrics } from '../../../src/history/validation';
import { loadGrossLb } from '../../../src/loads/fuelRecord';
import { memoryDayDb, TripStore } from '../../../src/trip/tripStore';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { defaultDrivetrain } from '../../../src/truck/physics/transmissionModel';
import { simulateRoute, flatKey, updatedForecast } from '../../../src/truck/simulation';
import { parseSettings } from '../../../src/truck/state/truckSettings';
import { buildTruckTerrain } from '../../../src/truck/terrain';
import { handleScenarioRequest } from '../../../src/truck/worker/handler';
import { FactsStore, memoryFactsDb } from '../../../src/work/factsStore';

it('reconciles irregular sampling without accepting reverse or reordered corridors', () => {
  const long = corridorCells([
    [-100, 40],
    [-99.9, 40],
  ]);
  const dense = corridorCells([
    [-100, 40],
    [-99.985, 40],
    [-99.94, 40],
    [-99.9, 40],
  ]);
  expect(directionalOverlap(long, dense)).toBe(1);
  expect(directionalOverlap(long, [...dense].reverse())).toBeLessThan(0.1);
  expect(
    directionalOverlap(
      long,
      corridorCells([
        [-99.9, 40],
        [-100, 40],
      ]),
    ),
  ).toBe(0);
});
it('interpolates by pump distance, never spanning missing observations', () => {
  const sample = { t0: 0, t1: 60000, m: 1000, d: 900, dt: 60, mv: 60, lng: 0, lat: 0, v: 17 };
  const samples = [sample, { ...sample, t0: 60000, t1: 120000, m: 500 }];
  const r = progress(samples, 0, 120000, 45000)!;
  expect(r).toEqual({ total: 1500, fraction: 0.5 });
  const c = {
    distanceM: Float64Array.of(0, 500, 1500),
    fuelGal: Float64Array.of(0, 1, 2),
    timeS: Float64Array.of(0, 30, 120),
  };
  expect(curveAt(c, r.fraction)).toBeCloseTo(1.25);
  expect(progress([sample], 0, 120000, 45000)).toBeNull();
  expect(progress([...samples, sample], 0, 120000, 45000)).toBeNull();
});
it('requires ten independent prospective pairs and rejects worse signed bias', () => {
  const scores = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    measuredGal: 100,
    correctedMiles: 700,
    genericGal: i % 2 ? 110 : 90,
    personalizedGal: 100,
    exclusion: null,
  }));
  expect(pairedMetrics([...scores.slice(1), scores[1]!]).promoted).toBe(false);
  expect(pairedMetrics(scores).promoted).toBe(true);
  expect(pairedMetrics(scores.map((x) => ({ ...x, personalizedGal: 101 }))).promoted).toBe(false);
});
it('prefers gross scale measurements and preserves rejected legacy inputs', () => {
  expect(loadGrossLb({ weight: '24000', scaleLbs: 64000 })).toEqual({ lb: 64000, assumed: false });
  const raw = { weightLb: 55000, cruiseMph: 70, typicalMpg: 'bad', flatReference: true };
  const migrated = parseSettings(raw);
  expect(migrated.flatMeasurement).toBeNull();
  expect(parseSettings(migrated).rejectedReference).toMatchObject({ typicalMpg: 'bad' });
});
it('indexes only changed complete file days and honors cancellation', async () => {
  const trips = new TripStore(memoryDayDb());
  const facts = new FactsStore(memoryFactsDb());
  const day = {
    deviceId: 'file',
    date: '2026-12-01',
    source: 'file' as const,
    tz: null,
    points: [],
    motion: [],
    events: [],
    vibration: [],
  };
  await trips.save([day, { ...day, date: '2026-12-02' }, { ...day, deviceId: 'other', source: 'bot' }]);
  expect(await indexLocalDays(trips, facts, '2026-12-02', AbortSignal.abort())).toBe(0);
  expect(await indexLocalDays(trips, facts, '2026-12-02')).toBe(1);
  expect(await indexLocalDays(trips, facts, '2026-12-02')).toBe(0);
  expect(facts.current()).toHaveLength(1);
});
const d = Array.from({ length: 401 }, (_, i) => i * 25);
const terrain = buildTruckTerrain({ d, e: d.map((x) => x * 0.05) }, { stepM: 25 });
const profile = defaultProfile(),
  dt = defaultDrivetrain();
const base = { targetSpeedMps: 28, massKg: 18000 };
it('reproduces a mid-route mass change and separates flat cache entries', () => {
  const heavy = simulateRoute(terrain, profile, dt, { ...base, massKg: 34000 });
  const light = simulateRoute(terrain, profile, dt, base);
  const schedule = { ...base, massSchedule: [{ startM: 5000, massKg: 34000 }] };
  const mixed = simulateRoute(terrain, profile, dt, schedule);
  expect(mixed.totals.fuelGal).toBeGreaterThan(light.totals.fuelGal);
  expect(mixed.totals.fuelGal).toBeLessThan(heavy.totals.fuelGal);
  expect(flatKey(terrain, profile, schedule)).not.toBe(flatKey(terrain, profile, base));
  expect(
    simulateRoute(terrain, profile, dt, { ...base, massSchedule: [{ startM: 0, massKg: -1 }] }).status,
  ).toBe('invalid');
});
it('runs a matched flat hill and retains elapsed consumption across a reroute', () => {
  const res = handleScenarioRequest({
    kind: 'scenarios',
    version: 1,
    profile,
    terrain,
    base: {},
    drivetrain: dt,
    speedsMph: [65],
  });
  if (!res.ok) throw Error(res.error);
  const sim = res.sims[0]!,
    hill = sim.hills![0]!;
  expect(hill.flatFuelGal).toBeLessThan(hill.fuelGal);
  const tracked = { fuelGal: 10, distanceM: 101000, routeBaseM: 100000, coveredS: 3600, gapS: 0 };
  const updated = updatedForecast(sim, tracked, 1000, 0.0001)!;
  expect(updated.updatedTotalFuelGal).toBeCloseTo(10 + sim.totals.fuelGal - sim.fuelGal[40]! + 0.9);
  expect(updatedForecast(sim, { ...tracked, routeBaseM: 0 }, 1000)?.updatedTotalFuelGal).toBeNull();
});

import { buildWork } from '../../../src/work/model';
import { load } from '../work/helpers';
import { scoreInterval } from '../../../src/history/alignment';
import { HISTORY } from '../../../src/config';
import type { DepartureForecast } from '../../../src/history/departure';
import { repeats } from '../../../src/history/panel';
import { deriveHistory } from '../../../src/history/derive';

it('prices a pump interval across loaded, intervening empty and next loaded miles, excluding future evidence', () => {
  const model = buildWork({
    loads: ['a', 'b'].map((id) => load(id, '12-01-2026 12:00', '12-01-2026 15:00')),
    facts: [],
    edits: {},
    enrich: {},
    estimates: {},
    costs: null,
    settlements: [],
    fillups: [],
    now: Date.UTC(2026, 11, 10),
  });
  const samples = Array.from({ length: 30 }, (_, i) => ({
    t0: i * 60000,
    t1: (i + 1) * 60000,
    m: 1000,
    d: 1000,
    dt: 60,
    mv: 60,
    lng: -100 + i * 0.01,
    lat: 40,
    v: 16.67,
  }));
  model.track = { samples, segments: [] };
  const originals = new Map<string, DepartureForecast>();
  const curve = {
    distanceM: Float64Array.of(0, 10000),
    fuelGal: Float64Array.of(0, 1),
    timeS: Float64Array.of(0, 600),
  };
  for (const t of model.trips) {
    const start = t.id === 'a' ? 0 : 20;
    const ts = start * 60000;
    t.pickup.depart = { ts, src: 'gps' };
    t.delivery.arrive = { ts: ts + 600000, src: 'gps' };
    const lanes = corridorCells(samples.slice(start, start + 10).map((s) => [s.lng, s.lat]));
    originals.set(t.id, {
      id: t.id,
      tripId: t.id,
      scope: 'test',
      modelSignature: HISTORY.modelVersion + ':test',
      routeSignature: t.id,
      pricePerGal: null,
      departedAt: ts,
      createdAt: -1,
      evidenceCutoffTs: -1,
      coverage: 'paired',
      curve,
      paired: {
        personal: { ...curve, fuelGal: Float64Array.of(0, 0.9) },
        genericIdlePerM: 0.00001,
        personalIdlePerM: 0.00001,
        deadheadGal: 0.8,
        deadheadM: 10000,
        stopS: 0,
        evidenceTrips: 3,
        promoted: false,
        lanes,
      },
    });
  }
  model.gaps = [
    {
      id: 'ab',
      fromTripId: 'a',
      toTripId: 'b',
      startTs: 600000,
      endTs: 1200000,
      emptyMiles: null,
      stops: [],
      pieces: [],
    },
  ];
  const interval = {
    fromFillupId: '1',
    toFillupId: '2',
    fromTs: 300000,
    toTs: 1500000,
    gallonsMeasured: 1.8,
    milesOdometer: 12.4,
    milesGps: 12.4,
    coverage: 1,
    mpg: 6.9,
    mpgSource: 'odometer' as const,
    engineMinutes: null,
    partialIds: [],
    flags: [],
    usable: true,
    gallonsModelled: null,
  };
  const r = scoreInterval(interval, model, originals);
  expect(r.genericGal).toBeCloseTo(1.9);
  expect(r.personalizedGal).toBeCloseTo(1.8);
  originals.get('b')!.createdAt = 700000;
  expect(scoreInterval(interval, model, originals).genericGal).toBeNull();
});

it('counts distinct visits for facility medians and never substitutes allocated gallons for recorded fuel', () => {
  const model = buildWork({
    loads: [load('a', '12-01-2026 12:00', '12-01-2026 15:00')],
    facts: [],
    edits: {},
    enrich: {},
    estimates: {},
    costs: null,
    settlements: [],
    fillups: [],
    now: Date.UTC(2026, 11, 10),
  });
  const t = deriveHistory(model, 'truck', 'trailer', Date.UTC(2026, 11, 10))[0]!;
  expect(t.recordedGal).toBeNull();
  const site = { key: 'p', label: 'Pickup', seconds: 600 };
  expect(repeats([{ ...t, facilities: [site, site] }])).toHaveLength(0);
  expect(
    repeats([
      { ...t, facilities: [site, site] },
      { ...t, id: 'b', facilities: [site] },
    ])[0],
  ).toMatchObject({ count: 2, minutes: 15 });
});

it('separates direction reversals, stopped samples and missing minutes', () => {
  const fix = (minute: number, lng: number, moving = true) => ({
    t0: minute * 60000,
    t1: (minute + 1) * 60000,
    dt: 60,
    mv: moving ? 60 : 0,
    m: moving ? 1000 : 0,
    d: 1000,
    v: moving ? 17 : 0,
    lng,
    lat: 40,
  });
  const runs = motionRuns([
    fix(0, -100),
    fix(1, -99.99),
    fix(2, -100),
    fix(3, -100, false),
    fix(4, -100.01),
    fix(7, -100.02),
  ]);
  expect(runs.map((r) => [r.start / 60000, r.end / 60000])).toEqual([
    [0, 2],
    [2, 3],
    [4, 5],
    [7, 8],
  ]);
  expect(directionalOverlap(corridorCells(runs[0]!.points), corridorCells(runs[1]!.points))).toBe(0);
});
