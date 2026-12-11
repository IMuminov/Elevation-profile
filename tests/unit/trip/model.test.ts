import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { importFiles } from '../../../src/trip/importFiles';
import { partsSum, waterfalls } from '../../../src/trip/modelTotals';
import { roundTogether } from '../../../src/trip/modelText';
import { computeTrip, prepareDay, type DayData, type TripResult } from '../../../src/trip/tripData';
import { newSegmentCache, runTripModel, type TripModelDeps } from '../../../src/trip/tripModel';
import type { TripWeather } from '../../../src/trip/tripWeather';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { evaluateFuel } from '../../../src/truck/physics/fuelModel';
import { aeroForce, roadForces } from '../../../src/truck/physics/roadResistance';
import { defaultTraceParams, partsFromRuns, runAll, type TraceSegment } from '../../../src/truck/simulation/drivenTrace';
import type { TripModelPayload } from '../../../src/truck/worker/tripModelClient';
import { handleTripModelRequest } from '../../../src/truck/worker/handler';
import type { SegmentWeather } from '../../../src/weather/segmentWeather';

const base = { massKg: 25_000, speedMps: 31, gradeFraction: 0.01, crr: 0.0055, cdA: 5.5, airDensity: 1.225 };

describe('wind, density and wet road in the road load', () => {
  it('zero wind, ρ 1.225 and a dry road give exactly the old result', () => {
    const a = roadForces(base)!;
    const b = roadForces({ ...base, headwindMps: 0, crosswindMps: 0, yawDragK: 8, crrFactor: 1 })!;
    expect(b).toEqual(a);
    expect(a.aero).toBeCloseTo(0.5 * 1.225 * 5.5 * 31 * 31, 9);
  });
  it('a headwind raises aero by (v+head)²; a tailwind lowers it; a faster tailwind pushes', () => {
    expect(aeroForce(31, 5.5, 1.225, { headMps: 4.47 })).toBeCloseTo(0.5 * 1.225 * 5.5 * 35.47 ** 2, 6);
    expect(aeroForce(31, 5.5, 1.225, { headMps: -4.47 })).toBeLessThan(aeroForce(31, 5.5, 1.225));
    expect(aeroForce(10, 5.5, 1.225, { headMps: -15 })).toBeLessThan(0);
  });
  it('a crosswind adds yaw drag (CdA₀(1 + k·yaw²)); no k means no change', () => {
    const yaw = Math.atan2(5, 31);
    expect(aeroForce(31, 5.5, 1.225, { crossMps: 5, yawK: 8 })).toBeCloseTo(0.5 * 1.225 * 5.5 * (1 + 8 * yaw * yaw) * 31 * 31, 6);
    expect(aeroForce(31, 5.5, 1.225, { crossMps: 5 })).toBe(aeroForce(31, 5.5, 1.225));
  });
  it('density scales aero and a wet road scales rolling', () => {
    expect(roadForces({ ...base, airDensity: 1.0 })!.aero).toBeLessThan(roadForces(base)!.aero);
    expect(roadForces({ ...base, crrFactor: 1.15 })!.roll).toBeCloseTo(roadForces(base)!.roll * 1.15, 9);
  });
  it('evaluateFuel: head wind burns more, tail wind less, nothing set leaves it unchanged', () => {
    const p = defaultProfile();
    const f = (x: object) => evaluateFuel(p, { speedMps: 31, gradeFraction: 0, ...x }).fuelGalPerH!;
    expect(f({ headwindMps: 4.47 })).toBeGreaterThan(f({}));
    expect(f({ headwindMps: -4.47 })).toBeLessThan(f({}));
    expect(f({ airDensity: 1.225, headwindMps: 0, crrFactor: 1 })).toBe(f({}));
  });
});

function seg(over: Partial<TraceSegment> = {}, n = 600, v = 31): TraceSegment {
  return {
    mode: 'cruise', dt: new Float64Array(n).fill(1), v0: new Float64Array(n).fill(v), v1: new Float64Array(n).fill(v),
    grade: new Float64Array(n), moving: new Uint8Array(n).fill(1), headMps: 0, crossMps: 0, rho: 1.225, wet: false, ...over,
  };
}
const P = defaultTraceParams(32.2);

describe('attribution by counterfactual runs', () => {
  const profile = defaultProfile();
  it('the parts add up to the as-driven total', () => {
    const grade = Float64Array.from({ length: 600 }, (_, i) => 0.02 * Math.sin(i / 40));
    const s = seg({ headMps: 5, crossMps: 3, rho: 1.05, wet: true, grade, mode: 'city' }, 600, 20);
    s.moving.fill(1, 0, 500); s.moving.fill(0, 500); s.v0.fill(0, 500); s.v1.fill(0, 500);
    const parts = partsFromRuns(runAll(s, profile, P));
    const sum = parts.baseline + parts.terrain + parts.wind + parts.idle + parts.speed + parts.stopGo;
    expect(sum).toBeCloseTo(parts.total, 9);
    expect(parts.idle).toBeGreaterThan(0);
    expect(parts.wind).toBeGreaterThan(0);
  });
  it('zero wind at ρ 1.225 leaves the result unchanged: no wind part', () => {
    const parts = partsFromRuns(runAll(seg(), profile, P));
    expect(parts.wind).toBe(0);
    expect(parts.terrain).toBe(0);
  });
  it('a headwind increases fuel, a tailwind decreases it, and only the wind part moves', () => {
    const calm = partsFromRuns(runAll(seg(), profile, P));
    const head = partsFromRuns(runAll(seg({ headMps: 4.5 }), profile, P));
    const tail = partsFromRuns(runAll(seg({ headMps: -4.5 }), profile, P));
    expect(head.total).toBeGreaterThan(calm.total);
    expect(tail.total).toBeLessThan(calm.total);
    expect(head.baseline).toBeCloseTo(calm.baseline, 9);
    expect(head.wind).toBeGreaterThan(0.2);
  });
  it('speed over the target is charged to speed; a climb to terrain; stop-and-go to the city part', () => {
    expect(partsFromRuns(runAll(seg({}, 600, 33), profile, P)).speed).toBeGreaterThan(0);
    expect(partsFromRuns(runAll(seg({}, 600, 25), profile, P)).speed).toBe(0);
    const up = seg({ grade: new Float64Array(600).fill(0.03) });
    expect(partsFromRuns(runAll(up, profile, P)).terrain).toBeGreaterThan(0);
    const sg = seg({ mode: 'city' }, 600, 10);
    for (let i = 0; i < 600; i++) { const hi = Math.floor(i / 20) % 2 === 0; sg.v0[i] = sg.v1[i] = hi ? 16 : 4; }
    sg.v0[0] = 16;
    expect(partsFromRuns(runAll(sg, profile, P)).stopGo).toBeGreaterThan(0);
  });
  it('the worker handler returns six runs per segment', () => {
    const r = handleTripModelRequest({ kind: 'trip-model', version: 1, profile, params: P, segments: [seg(), seg()] });
    expect(r.ok && r.runs.map((x) => x.length)).toEqual([6, 6]);
  });
});

describe('rounded figures still add up', () => {
  it('roundTogether keeps the sum', () => {
    const v = [12.34, 0.46, -1.26, 3.33];
    const r = roundTogether(v, 0.1);
    expect(Math.round(r.reduce((t, x) => t + x, 0) * 10) / 10).toBeCloseTo(Math.round(v.reduce((t, x) => t + x, 0) * 10) / 10, 6);
  });
});

// the synthetic story day through the whole model
const FX = 'tests/fixtures/trip/';
const story = JSON.parse(readFileSync(`${FX}story.json`, 'utf8')) as { fillups: Fillup[] };
let data: DayData, result: TripResult;
beforeAll(async () => {
  const { days } = await importFiles([{ name: 'a.zip', bytes: new Uint8Array(readFileSync(`${FX}trip-story-2026-12-09.zip`)) }]);
  data = prepareDay({ ...days[0]!, tz: 'America/Chicago' });
  result = computeTrip({ days: [data], fillups: story.fillups, loads: [] });
});

const flatDem = async (pts: unknown[]) => new Float32Array(pts.length).fill(300);
const rampDem = async (pts: unknown[]) => Float32Array.from(pts as number[][], (_, i) => 300 + 40 * Math.sin(i / 8)); // rolling hills every ~2.5 km
function deps(sampler: TripModelDeps['sampler'], calls: { n: number }): TripModelDeps {
  return {
    sampler, profile: () => defaultProfile(), cache: newSegmentCache(),
    client: { run: async (p: TripModelPayload) => { calls.n++; const r = handleTripModelRequest({ kind: 'trip-model', version: 1, ...p }); return r.ok ? r.runs : null; } },
  } as unknown as TripModelDeps;
}
const wxOf = (head: number, noWeather = false): TripWeather => ({
  segs: result.days.flatMap((d) => d.analysis.segments).map((s): SegmentWeather => ({
    startTs: s.startTs, endTs: s.endTs, noWeather, windMps: noWeather ? null : Math.abs(head), fromDeg: 0, headingDeg: 0,
    headMps: noWeather ? 0 : head, crossMps: noWeather ? 0 : 2, tempC: 5, pressureHpa: 900, rho: noWeather ? 1.225 : 1.1, wet: false, gustMps: null, source: noWeather ? null : 'open-meteo',
  })),
  summary: {} as never, source: 'open-meteo', backfill: null, tickAt: () => null,
});

describe('the model on the recorded story day', () => {
  it('runs on the recorded trace; parts add up per segment and per card', async () => {
    const calls = { n: 0 };
    const run = (await runTripModel(result, wxOf(0, true), deps(flatDem, calls)))!;
    expect(run.segments.length).toBe(data.analysis.segments.length);
    for (const s of run.segments) expect(partsSum(s.parts)).toBeCloseTo(s.parts.total, 8);
    const cards = waterfalls(run, result, story.fillups);
    expect(cards[0]!.id).toBe('selected');
    expect(cards.length).toBe(1 + result.intervals.filter((i) => i.usable).length);
    for (const c of cards) expect(partsSum(c.parts)).toBeCloseTo(c.parts.total, 8);
    const mpg = cards[0]!.distanceM / 1609.344 / cards[0]!.parts.total;
    expect(mpg).toBeGreaterThan(4);
    expect(mpg).toBeLessThan(12);
    const interval = cards.find((c) => c.measured)!;
    expect(interval.price!.perGal).toBeGreaterThan(0);
    expect(interval.vsMeasured).not.toBeNull();
  });
  it('a headwind increases the fuel; weather-less segments use still air and ρ 1.225', async () => {
    const calls = { n: 0 };
    const still = (await runTripModel(result, wxOf(0, true), deps(flatDem, calls)))!;
    const zero = (await runTripModel(result, null, deps(flatDem, calls)))!;
    const head = (await runTripModel(result, wxOf(4.5), deps(flatDem, calls)))!;
    const tot = (r: typeof still) => r.segments.reduce((t, s) => t + s.parts.total, 0);
    expect(tot(zero)).toBeCloseTo(tot(still), 9);
    expect(tot(head)).toBeGreaterThan(tot(still));
    expect(head.segments.reduce((t, s) => t + s.parts.wind, 0)).toBeGreaterThan(0.5);
    expect(still.segments.every((s) => s.noWeather)).toBe(true);
  });
  it('DEM hills make a terrain part; a flat DEM makes none', async () => {
    const calls = { n: 0 };
    const flat = (await runTripModel(result, null, deps(flatDem, calls)))!;
    const hills = (await runTripModel(result, null, deps(rampDem, calls)))!;
    const ter = (r: typeof flat) => r.segments.reduce((t, s) => t + Math.abs(s.parts.terrain), 0);
    expect(ter(flat)).toBeLessThan(0.01);
    expect(ter(hills)).toBeGreaterThan(ter(flat));
  });
  it('segments are cached: a second run sends nothing to the worker', async () => {
    const calls = { n: 0 };
    const d = deps(flatDem, calls);
    await runTripModel(result, null, d);
    const first = calls.n;
    await runTripModel(result, null, d);
    expect(first).toBe(1);
    expect(calls.n).toBe(1);
  });
  it('a failing elevation source throws (the view shows Try again)', async () => {
    const calls = { n: 0 };
    await expect(runTripModel(result, null, deps(async () => { throw new Error('tiles down'); }, calls))).rejects.toThrow('tiles down');
  });
});
