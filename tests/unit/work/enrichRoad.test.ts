// Part 9: terrain and weather per trip, the planned route's terrain in a v2 fuel estimate, a week's road and weather
// line, and the enrichment job end to end on a made-up recorded day (the fuel model run in-process). Everything made up.
import { describe, expect, it } from 'vitest';
import { GRADE_CLASSES, WORK } from '../../../src/config';
import { buildFuelRecord, parseFuelRecord } from '../../../src/loads/fuelRecord';
import { prepareDay } from '../../../src/trip/tripData';
import { newSegmentCache, type TrackTerrainOf } from '../../../src/trip/tripModel';
import type { Step } from '../../../src/trip/steps';
import type { RecordedDay, Segment, TrackPoint } from '../../../src/trip/types';
import { defaultProfile } from '../../../src/truck/physics/profile';
import type { TruckTerrain } from '../../../src/truck/terrain/types';
import { handleTripModelRequest } from '../../../src/truck/worker/handler';
import type { TripModelPayload } from '../../../src/truck/worker/tripModelClient';
import type { SegmentWeather } from '../../../src/weather/segmentWeather';
import { factsOf } from '../../../src/work/dayFacts';
import { routeTerrain } from '../../../src/work/enrichApply';
import { createEnrichJob, massOf } from '../../../src/work/enrichJob';
import { createEnrichStore } from '../../../src/work/enrichStore';
import { distanceWindow, steepest, terrainOf, thin } from '../../../src/work/terrainOf';
import type { Trip, WorkModel } from '../../../src/work/types';
import { weatherOf, weekRoad } from '../../../src/work/weatherOf';
import { milesOver, roadRows, weatherRows, windText } from '../../../src/weeks-page/roadSection';
import { M_PER_MI } from '../../../src/util/units';

const H = 3_600_000;

/** A day's track of `n` moving steps of 100 m a minute apart, over a terrain with one sample every 100 m. */
function track(n: number, elev: (d: number) => number, t0 = 0): TrackTerrainOf {
  const steps: Step[] = Array.from({ length: n }, (_, i) => ({ t0: t0 + i * 60_000, t1: t0 + (i + 1) * 60_000, dt: 60, distM: 100, speedMps: 100 / 60, moving: true, driveM: 100, lng: i * 0.001, lat: 0 }));
  const stepD = Float64Array.from(steps, (_, i) => (i + 1) * 100);
  const distance = Float64Array.from({ length: n + 1 }, (_, k) => k * 100);
  const elevation = distance.map(elev);
  const fuelGrade = distance.map((d, k) => (k ? (elev(d) - elev(d - 100)) / 100 : 0));
  const terrain = { stepM: 100, distance, elevation, fuelGrade, responsiveGrade: fuelGrade, sustainedGrade: fuelGrade, quality: [], windowsM: { responsiveM: 0, fuelM: 0, sustainedM: 0 }, coverage: {} } as unknown as TruckTerrain;
  return { steps, axis: { stepD, pts: [], d: [], lengthM: n * 100 }, terrain };
}

describe('terrain of the loaded phase (§4.5)', () => {
  // up 50 m over 1 km (5 %), then flat 1 km, then down 20 m over 1 km (2 %)
  const elev = (d: number): number => (d <= 1000 ? d * 0.05 : d <= 2000 ? 50 : 50 - (d - 2000) * 0.02);
  const t = track(30, elev);

  it('climb, descent, highest and lowest point, the steepest grade over the window, miles by grade class', () => {
    const r = terrainOf([t], 0, 30 * 60_000)!;
    expect(r.terrain).toMatchObject({ src: 'gps', maxElevM: 50, minElevM: 0 });
    // counted as the planned route counts its own (median, moving average, 3 m hysteresis): a little under the raw 50 and 20
    expect(r.terrain.climbM).toBeGreaterThan(46); expect(r.terrain.climbM).toBeLessThanOrEqual(50);
    expect(r.terrain.descentM).toBeGreaterThan(15); expect(r.terrain.descentM).toBeLessThanOrEqual(20);
    expect(r.terrain.steepestPct).toBeCloseTo(5, 6);
    expect(r.terrain.milesByGrade).toHaveLength(GRADE_CLASSES.length);
    expect(r.terrain.milesByGrade[2]).toBeCloseTo((10 * 100) / M_PER_MI, 6); // the 5 % climb: moderate
    expect(milesOver(r.terrain.milesByGrade)).toBeCloseTo(1000 / M_PER_MI, 6);
    expect(r.profile.d.length).toBeLessThanOrEqual(WORK.enrich.profilePoints);
  });

  it('only the part of the track inside the time window counts', () => {
    expect(distanceWindow(t, 20 * 60_000, 30 * 60_000)).toEqual([2000, 3000]);
    const r = terrainOf([t], 20 * 60_000, 30 * 60_000)!;
    expect(r.terrain.climbM).toBe(0);
    expect(r.terrain.descentM).toBeGreaterThan(15); expect(r.terrain.descentM).toBeLessThanOrEqual(20);
    expect(terrainOf([t], 40 * 60_000, 50 * 60_000)).toBeNull();
  });

  it('two days run on in the profile; no climb is counted across the night', () => {
    const day2 = track(10, (d) => 300 + d * 0.01, 24 * H);
    const r = terrainOf([t, day2], 0, 25 * H)!;
    expect(r.terrain.climbM).toBeGreaterThan(53); expect(r.terrain.climbM).toBeLessThanOrEqual(60); // 50 + 10, not the 270 m jump between the days
    expect(r.terrain.maxElevM).toBeCloseTo(310, 6);
    expect(r.profile.d[r.profile.d.length - 1]).toBe(3000 + 1000);
  });

  it('steepest: null when no window fits; thinning keeps the last distance', () => {
    expect(steepest([{ d: 0, e: 0, day: 0 }, { d: 100, e: 10, day: 0 }], 800)).toBeNull();
    const p = thin(Array.from({ length: 10 }, (_, i) => ({ d: i * 10, e: i, g: NaN })), 3);
    expect(p.d).toEqual([30, 70, 90]);
    expect(p.g.every(Number.isNaN)).toBe(true);
  });
});

describe('weather of a trip (§4.5)', () => {
  const seg = (startTs: number, endTs: number): Segment => ({ startTs, endTs, mode: 'cruise', distanceM: 10_000, movingS: (endTs - startTs) / 1000, windows: 1, meanSpeedMps: 25, posAccelJPerKg: 0, harshEvents: 0 });
  const wx = (tempC: number | null, headMps: number, wet: boolean, noWeather = false): SegmentWeather => ({
    startTs: 0, endTs: 0, noWeather, windMps: 5, fromDeg: 0, headingDeg: 0, headMps, crossMps: 0, tempC, pressureHpa: null, rho: 1.2, wet, gustMps: null, source: 'phone',
  });
  const segments = [seg(0, H), seg(H, 2 * H), seg(2 * H, 3 * H), seg(10 * H, 11 * H)];
  const segs = [wx(-2, 3, true), wx(4, 1, false), wx(8, -1, true), wx(30, 0, false)].map((w, i) => ({ ...w, startTs: segments[i]!.startTs, endTs: segments[i]!.endTs }));

  it('cut to the trip: temperatures, mean head wind by distance, wet time, snow when wet at or below freezing', () => {
    const w = weatherOf({ segs }, segments, 0, 3 * H)!;
    expect(w).toMatchObject({ tempMinC: -2, tempMaxC: 8, wetS: 7200, snowS: 3600 });
    expect(w.tempMeanC).toBeCloseTo(10 / 3, 9);
    expect(w.headMps).toBeCloseTo(1, 9);
    expect(weatherOf({ segs: [] }, segments, 0, H)).toBeNull(); // the weather of another selection
    expect(weatherOf({ segs: segs.map((s) => ({ ...s, noWeather: true })) }, segments, 0, 3 * H)).toBeNull();
  });

  it('the rows and the week line', () => {
    const w = weatherOf({ segs }, segments, 0, 3 * H)!;
    expect(weatherRows(w).map((r) => r.value)).toEqual(['28 °F to 46 °F · mean 38 °F', '2 mph head wind', '2 h', '1 h']);
    expect(weatherRows(null)[0]!.value).toMatch(/^— /);
    expect(windText(-2)).toBe('4 mph tail wind');
    expect(windText(0.1)).toBe('calm');
    const trips = [
      { terrain: { src: 'gps', climbM: 100, descentM: 0, maxElevM: 400, minElevM: 0, steepestPct: 3, milesByGrade: [10] }, weather: w, miles: { loaded: { v: 300, src: 'board', est: false }, gps: null, coverage: null } },
      { terrain: { src: 'route', climbM: 50, descentM: 0, maxElevM: 900, minElevM: null, steepestPct: null, milesByGrade: [] }, weather: null, miles: { loaded: null, gps: null, coverage: null } },
      { terrain: null, weather: null, miles: { loaded: null, gps: null, coverage: null } },
    ] as unknown as Trip[];
    expect(weekRoad(trips)).toEqual({ climbM: 150, maxElevM: 900, headMps: w.headMps, tempMinC: -2, tempMaxC: 8, wetS: 7200, trips: 2 });
    expect(weekRoad([trips[2]!])).toBeNull();
  });
});

describe('the planned route\'s terrain (FuelRecord v2)', () => {
  const inputs = {
    load: { id: 'X', loadNo: null, broker: null, rate: null, weight: null, equipment: null, commodity: null,
      pickup: { when: null, address: 'a', zip: null }, delivery: { when: null, address: 'b', zip: null }, miles: { deadhead: null, loaded: null, total: null } },
    sim: { speedMph: 65, fuelGal: 100, distanceM: 160934, reducedFidelity: false, terrainUsableFraction: 1 },
    weightLb: 70000, cruiseMph: 65, zipOnly: false, nowIso: '2026-12-09T00:00:00.000Z',
  };
  it('a record with the route\'s climb, descent and highest point is v2 and reads back; v1 still reads', () => {
    const v2 = buildFuelRecord({ ...inputs, terrain: { climbM: 1234.56, descentM: 1000, maxElevM: 1500 } });
    expect(v2).toMatchObject({ v: 2, climbM: 1234.6, descentM: 1000, maxElevM: 1500 });
    expect(parseFuelRecord(JSON.parse(JSON.stringify(v2)))).toEqual(v2);
    const v1 = buildFuelRecord(inputs);
    expect(v1.v).toBe(1);
    expect('climbM' in v1).toBe(false);
    expect(parseFuelRecord(JSON.parse(JSON.stringify(v1)))).toEqual(v1);
    expect(parseFuelRecord({ ...v2, climbM: -5 })).toBeNull();
    expect(parseFuelRecord({ ...v2, maxElevM: undefined })).toBeNull();
    expect(parseFuelRecord({ ...v2, v: 3 })).toBeNull();
  });
  it('shown as the planned route without a recording; nothing from a v1 record', () => {
    const v2 = buildFuelRecord({ ...inputs, terrain: { climbM: 600, descentM: 500, maxElevM: 800 } });
    expect(routeTerrain(v2)).toMatchObject({ src: 'route', climbM: 600, descentM: 500, maxElevM: 800, steepestPct: null });
    expect(routeTerrain(buildFuelRecord(inputs))).toBeNull();
    const rows = roadRows({ terrain: routeTerrain(v2) });
    expect(rows.map((r) => r.value)).toEqual(['1,969 ft', '1,640 ft', '2,625 ft', '—', '—']);
  });
});

describe('the enrichment job on a recorded day', () => {
  const T0 = Date.parse('2026-11-16T14:00:00Z');
  const pt = (ts: number, lng: number, speedMps: number): TrackPoint => ({ ts, lng, lat: 40, altM: 200, speedMps, bearingDeg: 90, hAccM: 5, pressureHpa: null });
  /** 40 min driving east at 25 m/s, 10 min standing, 30 min driving. */
  function rawDay(): RecordedDay {
    const pts: TrackPoint[] = [];
    const dLng = 25 / (111_320 * Math.cos((40 * Math.PI) / 180));
    let lng = -90, t = T0;
    for (let i = 0; i < 40 * 60; i++) { pts.push(pt(t, lng, 25)); lng += dLng; t += 1000; }
    for (let i = 0; i < 20; i++) { pts.push(pt(t, lng, 0)); t += 30_000; }
    for (let i = 0; i < 30 * 60; i++) { pts.push(pt(t, lng, 25)); lng += dLng; t += 1000; }
    return { date: '2026-11-16', deviceId: 'TEST-PHONE', source: 'bot', tz: 'America/Chicago', points: pts, motion: [], events: [], vibration: [] };
  }
  const raw = rawDay();
  const facts = [factsOf(prepareDay(raw), 1)];
  const end = T0 + 80 * 60_000;
  const trip = {
    id: 'T', status: 'closed', startTs: T0 - 60_000, endTs: end,
    phases: [{ kind: 'pickup', startTs: T0 - 60_000, endTs: T0 }, { kind: 'loaded', startTs: T0, endTs: end - 60_000 }, { kind: 'delivery', startTs: end - 60_000, endTs: end }],
    weight: { grossLb: { v: 70_000, src: 'board', est: false } },
  } as unknown as Trip;
  const work: Pick<WorkModel, 'trips' | 'gaps' | 'intervals' | 'fillTs'> = { trips: [trip], gaps: [], intervals: [], fillTs: [] };

  function job(get: (d: string, date: string) => Promise<RecordedDay | null> = async () => raw) {
    const store = createEnrichStore(null);
    let calibrated = 0, modelRuns = 0;
    const j = createEnrichJob({
      work: () => work, facts: () => facts, raw: { list: async () => [{ deviceId: 'TEST-PHONE', date: '2026-11-16' }], get },
      prepare: prepareDay, fillups: () => [], places: () => [], weather: async () => null,
      model: {
        // the road rises 1 m every 100 m eastward
        sampler: async (points) => points.map(([lng]) => (lng + 90) * 850),
        client: { run: async (p: TripModelPayload) => { modelRuns++; const r = handleTripModelRequest({ kind: 'trip-model', version: 1, ...p }); return r.ok ? r.runs : null; } },
        profile: () => defaultProfile(), cache: newSegmentCache(),
      },
      basis: () => 'b', store, calibrate: () => { calibrated++; },
    });
    return { j, store, counts: () => ({ calibrated, modelRuns }) };
  }

  it('models the trip once: slices, parts, the terrain of the loaded phase; the calibration gets the run', async () => {
    const { j, store, counts } = job();
    expect(await j.run()).toBe(1);
    const r = store.all()['trip:T']!;
    expect(r.slices).toHaveLength(1);
    expect(r.slices[0]!.gal).toBeGreaterThan(0);
    expect(r.parts!.total).toBeCloseTo(r.slices[0]!.gal, 6);
    expect(r.terrain!.src).toBe('gps');
    // ≈ 105 km of road rising about 1 %: ~ 1 km of climb, no descent to speak of
    expect(r.terrain!.climbM).toBeGreaterThan(700);
    expect(r.terrain!.descentM).toBeLessThan(50);
    expect(r.weather).toBeNull();
    expect(JSON.stringify(r).length).toBeLessThanOrEqual(WORK.enrich.maxBytes);
    expect(counts().calibrated).toBe(1);
    // nothing changed: nothing to do
    expect(await j.run()).toBe(0);
    expect(counts().modelRuns).toBe(1);
  });

  it('a raw day gone from the device: nothing made, and not tried again in this visit', async () => {
    let asked = 0;
    const { j, store } = job(async () => { asked++; return null; });
    expect(await j.run()).toBe(0);
    expect(await j.run()).toBe(0);
    expect(asked).toBe(1);
    expect(store.all()).toEqual({});
  });

  it('the mass: the load\'s gross weight inside the loaded phase, tare outside it', () => {
    const m = massOf({ loaded: [10, 20], grossLb: 70_000 });
    expect(m(15)).toMatchObject({ kind: 'loaded' });
    expect(m(15).massKg).toBeCloseTo(70_000 * 0.45359237, 6);
    expect(m(25)).toMatchObject({ kind: 'deadhead' });
    expect(massOf({ loaded: null, grossLb: 70_000 })(15).kind).toBe('deadhead');
  });
});
