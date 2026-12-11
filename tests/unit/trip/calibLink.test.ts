import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRIP } from '../../../src/config';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { calibSignature, effectiveProfile, saveIntervals, tripMass } from '../../../src/trip/calibLink';
import { createCalibStore } from '../../../src/trip/calibStore';
import { FEATURES } from '../../../src/trip/calibFeatures';
import type { CalibRow } from '../../../src/trip/calibrate';
import { importFiles } from '../../../src/trip/importFiles';
import { buildLoadPlaces } from '../../../src/trip/loadPlaces';
import { attachCalibration, waterfalls, withModelled } from '../../../src/trip/modelTotals';
import { computeTrip, prepareDay, type TripResult } from '../../../src/trip/tripData';
import { modelBasis, newSegmentCache, runTripModel, type TripModelDeps, type TripModelRun } from '../../../src/trip/tripModel';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { lbToKg } from '../../../src/truck/physics/units';
import { handleTripModelRequest } from '../../../src/truck/worker/handler';
import type { TripModelPayload } from '../../../src/truck/worker/tripModelClient';

// The synthetic story day (no real data): Amarillo pickup (38,000 lb), highway, fuel, Wichita Falls delivery.
const FX = 'tests/fixtures/trip/';
const story = JSON.parse(readFileSync(`${FX}story.json`, 'utf8')) as { places: Record<'pickup' | 'delivery', [number, number]>; fillups: Fillup[]; load: Load };
const search = async (q: string) => [{ label: q, kind: 'x', lngLat: /AMARILLO/i.test(q) ? story.places.pickup : story.places.delivery }];
const prior = defaultProfile();
const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const flatDem = async (pts: unknown[]) => new Float32Array(pts.length).fill(300);

let result: TripResult, places: Awaited<ReturnType<typeof buildLoadPlaces>>['places'];
const deps = (profile: () => typeof prior): TripModelDeps => ({
  sampler: flatDem, profile, priorProfile: () => prior, cache: newSegmentCache(),
  client: { run: async (p: TripModelPayload) => { const r = handleTripModelRequest({ kind: 'trip-model', version: 1, ...p }); return r.ok ? r.runs : null; } },
} as unknown as TripModelDeps);

beforeAll(async () => {
  const { days } = await importFiles([{ name: 'a.zip', bytes: new Uint8Array(readFileSync(`${FX}trip-story-2026-12-09.zip`)) }]);
  places = (await buildLoadPlaces([story.load], search)).places;
  result = computeTrip({ days: [prepareDay({ ...days[0]!, tz: 'America/Chicago' })], fillups: story.fillups, loads: places });
});

describe('the story day with its load', () => {
  it('the truck is loaded (tare + 38,000 lb) between pickup and delivery, deadhead before and after', () => {
    const m = tripMass(result, [story.load], places, prior.massKg);
    expect(m.matchedLoads).toBe(1);
    const pick = result.links.stops.find((s) => s.kind === 'pickup')!, del = result.links.stops.find((s) => s.kind === 'delivery')!;
    expect(m.at((pick.endTs + del.startTs) / 2)).toEqual({ massKg: lbToKg(TRIP.calib.tareLb + 38000), kind: 'loaded' });
    expect(m.at(pick.startTs - 60_000).kind).toBe('deadhead');
    expect(m.at(del.endTs + 60_000).kind).toBe('deadhead');
    expect(tripMass(result, [story.load], [], prior.massKg).at(pick.endTs + 1).kind).toBe('unknown'); // no matched load
  });

  let run: TripModelRun;
  it('the model runs at the per-segment mass, and the usable interval becomes one calibration row', async () => {
    const m = tripMass(result, [story.load], places, prior.massKg);
    run = (await runTripModel(result, null, deps(() => prior), undefined, m.at))!;
    expect(run.basis).toBe(modelBasis(prior));
    expect(run.segments.some((s) => s.massKind === 'loaded')).toBe(true);
    const store = createCalibStore(mem());
    expect(saveIntervals(store, run, result, prior, 1)).toBe(1);
    expect(saveIntervals(store, run, result, prior, 2)).toBe(0); // nothing new: nothing written
    const row = Object.values(store.get().rows)[0]!;
    expect(row.x).toHaveLength(FEATURES.length);
    expect(row.x.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
    expect(row.massKnownShare).toBeGreaterThan(0.99);
    expect(row.noWeatherShare).toBe(1); // no weather in this run
    // the feature total is the prior model's total for the interval (the Part 8 card)
    const card = waterfalls(run, result, story.fillups).find((c) => c.measured)!;
    expect(Math.abs(row.x.reduce((t, v) => t + v, 0) - card.parts.total) / card.parts.total).toBeLessThan(0.03);
  });

  it('fills gallonsModelled and attaches the fit to the interval card', () => {
    const cards = waterfalls(run, result, story.fillups);
    const filled = withModelled(result.intervals, cards);
    expect(filled.find((i) => i.usable)!.gallonsModelled).toBeGreaterThan(0);
    expect(filled.find((i) => !i.usable)!.gallonsModelled).toBeNull();
    const withFit = attachCalibration(cards, [{ key: 'f1>f2', measuredGal: 17, priorGal: 1, fitGal: 1, priorErr: 0.1, fitErr: 0.02, looGal: 1, looErr: -0.04 }]);
    expect(withFit.find((c) => c.id === 'interval:f2')!.calib!.looErr).toBe(-0.04);
    expect(withFit[0]!.calib).toBeNull();
  });

  it('the profile stays at the priors below 15 intervals, and switches to the calibrated one at 15 when the owner has it on', () => {
    const store = createCalibStore(mem());
    const row = Object.values((() => { const s = createCalibStore(mem()); saveIntervals(s, run, result, prior, 1); return s.get().rows; })())[0]!;
    const many = (n: number): CalibRow[] => Array.from({ length: n }, (_, i) => ({
      ...row, key: `a${i}>a${i + 1}`, fromTs: i * 1e6, toTs: (i + 1) * 1e6, measuredGal: row.x.reduce((t, v) => t + v, 0) * 1.12, massKnownShare: 1, noWeatherShare: 0,
    }));
    store.upsert(many(14));
    store.setEnabled(true);
    expect(effectiveProfile(store, prior)).toBe(prior);
    expect(calibSignature(store, prior)).toBe('priors');
    store.upsert(many(15));
    const cal = effectiveProfile(store, prior);
    expect(cal).not.toBe(prior);
    expect(calibSignature(store, prior)).toMatch(/^cal:/);
    store.setEnabled(false);
    expect(effectiveProfile(store, prior)).toBe(prior);
    // a different truck setting is a different basis: the rows are not mixed in
    store.setEnabled(true);
    expect(effectiveProfile(store, { ...prior, cdA: prior.cdA * 1.3 }).cdA).toBeCloseTo(prior.cdA * 1.3, 9);
  });
});
