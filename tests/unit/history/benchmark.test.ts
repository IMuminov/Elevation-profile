import { expect, it } from 'vitest';
import { indexLocalDays } from '../../../src/history/importLocal';
import { memoryDayDb, TripStore } from '../../../src/trip/tripStore';
import { memoryFactsDb, FactsStore } from '../../../src/work/factsStore';
import { buildTruckTerrain } from '../../../src/truck/terrain';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { defaultDrivetrain } from '../../../src/truck/physics/transmissionModel';
import { handleScenarioRequest } from '../../../src/truck/worker/handler';
import { M_PER_MILE } from '../../../src/truck/physics/units';
import { updatedForecast } from '../../../src/truck/simulation/tripAggregator';
import { forecastCandidate } from '../../../src/history/departure';
import { lockDeparture, memoryDepartureDb } from '../../../src/history/departureStore';
import { replayGallons } from '../../../src/history/runtime';
import { remainingCurve } from '../../../src/history/reroute';
import { destinationTime } from '../../../src/history/arrival';

it('indexes 90 completed file days once and yields between batches', async () => {
  const trips = new TripStore(memoryDayDb()),
    facts = new FactsStore(memoryFactsDb());
  for (let i = 0; i < 90; i++) {
    const t = Date.UTC(2026, 0, 1 + i);
    const points = Array.from({ length: 601 }, (_, s) => ({
      ts: t + s * 1000,
      lat: 40,
      lng: -100 + s * 0.0002,
      altM: 100,
      speedMps: 17,
      bearingDeg: 90,
      hAccM: 5,
      pressureHpa: null,
    }));
    await trips.save([
      {
        date: new Date(t).toISOString().slice(0, 10),
        deviceId: 'file',
        source: 'file',
        tz: null,
        points,
        motion: [],
        events: [],
        vibration: [],
      },
    ]);
  }
  let ticks = 0;
  const timer = setInterval(() => ticks++, 1);
  const start = performance.now();
  try {
    expect(await indexLocalDays(trips, facts, '2026-04-01')).toBe(90);
    const end = performance.now();
    expect(await indexLocalDays(trips, facts, '2026-04-01')).toBe(0);
    const repeat = performance.now() - end;
    expect(facts.current()).toHaveLength(90);
    expect(ticks).toBeGreaterThan(0);
    // eslint-disable-next-line no-console -- report reproducible performance measurements
    console.info(
      'Synthetic imports',
      JSON.stringify({
        coldMs: end - start,
        repeatMs: repeat,
        bytes: JSON.stringify(facts.current()).length,
        ticks,
      }),
    );
  } finally {
    clearInterval(timer);
  }
}, 30000);

it('retains the first forecast over a 500 mile route, a stop, a recording gap and a reroute', async () => {
  const length = 500 * M_PER_MILE;
  const d = Array.from({ length: 10001 }, (_, i) => (i * length) / 10000);
  const e = d.map((x) => Math.min(10000, Math.max(0, x - 200000)) * 0.05 + 100);
  const terrain = buildTruckTerrain({ d, e }, { stepM: 80 });
  const start = performance.now();
  const runs = handleScenarioRequest({
    kind: 'scenarios',
    version: 1,
    terrain,
    profile: defaultProfile(),
    drivetrain: defaultDrivetrain(),
    base: {},
    speedsMph: [70],
  });
  if (!runs.ok) throw Error(runs.error);
  const sim = runs.sims[0]!;
  expect(sim.status).toBe('complete');
  expect(sim.hills?.length).toBeGreaterThan(0);
  const end = performance.now();
  const db = memoryDepartureDb();
  const original = forecastCandidate({
    id: 'first',
    scope: 'truck',
    tripId: 'abc',
    routeSignature: 'original',
    modelSignature: 'initial',
    now: 10,
    pricePerGal: 4,
    sim,
    simulationMode: false,
  })!;
  await db.putCandidate(original);
  await lockDeparture(db, 'truck', 'abc', { ts: 20, src: 'gps' });
  await db.putCandidate({ ...original, id: 'later', version: 'reroute', createdAt: 30, pricePerGal: 5 });
  const originalAfter = await lockDeparture(db, 'truck', 'abc', { ts: 50, src: 'override' });
  expect(originalAfter?.id).toBe('first');
  expect(originalAfter?.pricePerGal).toBe(4);
  const idle = 0.7 / 2;
  const tracked = {
    fuelGal: 12 + idle,
    coveredS: 7200 + 1800,
    gapS: 30,
    routeBaseM: 50 * M_PER_MILE,
    distanceM: 100 * M_PER_MILE,
  };
  const result = updatedForecast(sim, tracked, 50 * M_PER_MILE)!;
  expect(result.remaining.remainingDistanceM / M_PER_MILE).toBeCloseTo(450);
  expect(result.updatedTotalFuelGal).toBeCloseTo(12 + idle + result.remaining.remainingFuelGal);
  expect(updatedForecast(sim, { ...tracked, gapS: 9000 }, 50 * M_PER_MILE)?.updatedTotalFuelGal).toBeNull();
  const suffix = remainingCurve(sim, 50 * M_PER_MILE)!;
  expect(suffix.distanceM[0]).toBe(0);
  expect(suffix.fuelGal[0]).toBe(0);
  expect(suffix.distanceM.at(-1)).toBeCloseTo(result.remaining.remainingDistanceM);
  expect(suffix.fuelGal.at(-1)).toBeCloseTo(result.remaining.remainingFuelGal);
  expect(remainingCurve(sim, length + 1)).toBeNull();
  const lookup = performance.now();
  for (let i = 0; i < 10000; i++) updatedForecast(sim, tracked, (i * length) / 10000);
  // eslint-disable-next-line no-console -- report reproducible performance measurements
  console.info(
    'Synthetic 500 miles',
    JSON.stringify({
      workerHandlerMs: end - start,
      lookup10kMs: performance.now() - lookup,
      curveBytes: sim.distance.byteLength * 3,
    }),
  );
}, 30000);

it('only shows a continuous, independently modeled replay, with destination-local travel time', () => {
  const a = { fromTs: 0, toTs: 10, gal: 2 },
    b = { fromTs: 10, toTs: 20, gal: 3 };
  expect(replayGallons([a, b], 0, 20)).toBe(5);
  expect(replayGallons([a, a, b], 0, 20)).toBeNull();
  expect(replayGallons([a], 0, 20)).toBeNull();
  expect(
    destinationTime(Date.UTC(2026, 0, 1, 18), {
      when: null,
      address: '100 Example St, Newark, NJ 07101',
      zip: '07101',
    }),
  ).toContain('EST');
});
