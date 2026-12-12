import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LOADS_UI, TRIP } from '../../../src/config';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { tripMass } from '../../../src/trip/calibLink';
import { createCostStore, defaultCosts, parseCosts, parseUsd, type CostSettings } from '../../../src/money/costs';
import { ledgerInputs, loadMoney, weekMoney } from '../../../src/money/ledger';
import { loadInsights, weekInsights, weekSentence } from '../../../src/trip/insights';
import { importFiles } from '../../../src/trip/importFiles';
import { buildLoadPlaces } from '../../../src/trip/loadPlaces';
import { computeTrip, prepareDay, type TripResult } from '../../../src/trip/tripData';
import { newSegmentCache, runTripModel, type TripModelDeps, type TripModelRun } from '../../../src/trip/tripModel';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { handleTripModelRequest } from '../../../src/truck/worker/handler';
import type { TripModelPayload } from '../../../src/truck/worker/tripModelClient';

// Synthetic story day (2026-12-09, a Wednesday): Amarillo pickup (38,000 lb, rate $1,800) → Wichita Falls delivery.
const FX = 'tests/fixtures/trip/';
const story = JSON.parse(readFileSync(`${FX}story.json`, 'utf8')) as { places: Record<'pickup' | 'delivery', [number, number]>; fillups: Fillup[]; load: Load };
const search = async (q: string) => [{ label: q, kind: 'x', lngLat: /AMARILLO/i.test(q) ? story.places.pickup : story.places.delivery }];
const prior = defaultProfile();
let result: TripResult, run: TripModelRun;

beforeAll(async () => {
  const { days } = await importFiles([{ name: 'a.zip', bytes: new Uint8Array(readFileSync(`${FX}trip-story-2026-12-09.zip`)) }]);
  const { places } = await buildLoadPlaces([story.load], search);
  result = computeTrip({ days: [prepareDay({ ...days[0]!, tz: 'America/Chicago' })], fillups: story.fillups, loads: places });
  const deps = {
    sampler: async (pts: unknown[]) => new Float32Array(pts.length).fill(300), profile: () => prior, priorProfile: () => prior, cache: newSegmentCache(),
    client: { run: async (p: TripModelPayload) => { const r = handleTripModelRequest({ kind: 'trip-model', version: 1, ...p }); return r.ok ? r.runs : null; } },
  } as unknown as TripModelDeps;
  run = (await runTripModel(result, null, deps, undefined, tripMass(result, [story.load], places, prior.massKg).at))!;
});

const DONE = '2026-12-20'; // a day after the story week ended: its fixed costs count all 7 days
const costs = (over: Partial<CostSettings> = {}): CostSettings => ({ ...defaultCosts(), ...over });

describe('the weekly card', () => {
  it('finds the Monday–Sunday week of the recorded day and its miles, loaded and empty', () => {
    const [w] = weekInsights(run, result, story.fillups, [story.load], costs(), DONE);
    expect(weekInsights(run, result, story.fillups, [story.load], costs(), DONE)).toHaveLength(1);
    expect(w!.key).toBe('2026-12-07');
    expect(w!.days).toBe(1);
    expect(w!.miles).toBeGreaterThan(100);
    expect(w!.loadedMiles).toBeGreaterThan(50);
    expect(w!.loadedMiles + w!.deadheadMiles + w!.unknownMiles).toBeCloseTo(w!.miles, 6);
  });
  it('the mpg losses add up to the gap between the baseline and the as-driven mpg', () => {
    const w = weekInsights(run, result, story.fillups, [story.load], costs(), DONE)[0]!;
    const l = w.loss!;
    expect(l.wind + l.terrain + l.idle + l.speed + l.stopGo).toBeCloseTo(w.baselineMpg! - w.mpg!, 9);
    expect(w.baselineMpg!).toBeGreaterThanOrEqual(w.mpg! - 1e-9);
  });
  it('costs add up: fuel at the fill-up price + DEF + tolls + maintenance + fixed for the days of the week so far', () => {
    const c = costs({ fixedWeekly: { truckPayment: 700, insurance: 140, permits: 0, iftaFee: 70, other: 0 }, maintPerMile: 0.1, defPerGal: 3, tolls: { L1: 25 } });
    const w = weekInsights(run, result, story.fillups, [story.load], c, DONE)[0]!;
    const m = w.costs!;
    expect(w.pricePerGal).toBeCloseTo(3.4, 6);
    expect(m.fuel).toBeCloseTo(w.gal * 3.4, 6);
    expect(m.def).toBeCloseTo(w.gal * TRIP.costs.defShareOfDiesel * 3, 6);
    expect(m.tolls).toBe(25);
    expect(m.maint).toBeCloseTo(w.miles * 0.1, 6);
    expect(m.fixed).toBeCloseTo(910, 6); // the week is over: all of it, however many days were recorded
    expect(weekInsights(run, result, story.fillups, [story.load], c, '2026-12-09')[0]!.costs!.fixed).toBeCloseTo((910 / 7) * 3, 6); // Wednesday: Mon–Wed
    expect(m.total).toBeCloseTo(m.fuel! + m.def! + 25 + m.maint + m.fixed, 6);
    expect(w.costPerMile).toBeCloseTo(m.total! / w.miles, 9);
    expect(w.breakEvenPerLoadedMile!).toBeGreaterThan(w.breakEvenPerMile!); // fewer loaded miles than miles
    expect(w.revenue).toMatchObject({ grossUsd: 1800, usd: 1800 * (1 - LOADS_UI.companyCutPercent / 100), loads: 1 });
    expect(w.revenue!.perLoadedMile).toBeCloseTo(w.revenue!.usd / w.loadedMiles, 6);
  });
  it('without a fill-up price there are gallons but no dollars', () => {
    const w = weekInsights(run, result, [], [story.load], costs(), DONE)[0]!;
    expect(w.pricePerGal).toBeNull();
    expect(w.costs!.total).toBeNull();
    expect(w.breakEvenPerLoadedMile).toBeNull();
  });
  it('the sentence uses only the week\'s numbers', () => {
    const w = weekInsights(run, result, story.fillups, [story.load], costs(), DONE)[0]!;
    const t = weekSentence(w);
    expect(t).toContain(`${w.mpg!.toFixed(1)} mpg (ground) vs ${w.baselineMpg!.toFixed(1)} baseline`);
    expect(/terrain \(-?\d+\.\d gal, \$-?\d+\)/.test(t)).toBe(Math.abs(w.terrain.gal) >= 0.05); // flat DEM here: none
    const hilly = weekSentence({ ...w, terrain: { gal: 21, usd: 80 }, loss: { ...w.loss!, terrain: 0.2 } });
    expect(hilly).toContain('−0.20 terrain (21.0 gal, $80)');
    expect(weekSentence({ ...w, loss: null })).toContain('Not enough driving');
  });
});

describe('the cost of a load', () => {
  it('loaded miles, deadhead, fuel, DEF, tolls and the net per mile and per hour', () => {
    const c = costs({ maintPerMile: 0.05, tolls: { L1: 30 } });
    const [l] = loadInsights(run, result, story.fillups, [story.load], c);
    expect(loadInsights(run, result, story.fillups, [story.load], c)).toHaveLength(1);
    expect(l).toMatchObject({ loadId: 'L1', loadNo: '4471', rate: 1800, cut: 1800 * LOADS_UI.companyCutPercent / 100, tolls: 30 });
    expect(l!.loadedMiles).toBeGreaterThan(50);
    expect(l!.gal).toBeGreaterThan(5);
    const variable = l!.fuel! + l!.def! + 30; // maintenance is taken off per week, not per load
    expect(l!.net).toBeCloseTo(1800 - l!.cut! - variable, 6);
    expect(l!.netPerMile).toBeCloseTo(l!.net! / (l!.loadedMiles + l!.deadheadMiles), 9);
    expect(l!.netPerLoadedMile!).toBeGreaterThan(l!.netPerMile! - 1e-9);
    expect(l!.hours).toBeGreaterThan(3);
    expect(l!.netPerHour).toBeCloseTo(l!.net! / l!.hours, 9);
  });
  it('the net equals the ledger\'s net for the same load (Trips → measured store → Loads/Finance)', () => {
    const c = costs({ maintPerMile: 0.05, tolls: { L1: 30 } });
    const [l] = loadInsights(run, result, story.fillups, [story.load], c);
    const m = loadMoney(story.load, ledgerInputs(new Map(), c, () => ({ fuelGal: l!.gal, fuelUsd: l!.fuel!, defUsd: l!.def!, loadedMiles: l!.loadedMiles, measuredShare: l!.measuredShare })));
    expect(m.netUsd).toBeCloseTo(l!.net!, 9);
    const wk = weekMoney('2026-12-07', [story.load], ledgerInputs(new Map(), c, () => ({ fuelGal: l!.gal, fuelUsd: l!.fuel!, defUsd: l!.def!, loadedMiles: l!.loadedMiles, measuredShare: l!.measuredShare })), DONE);
    expect(wk.loadsNetUsd).toBeCloseTo(l!.net!, 9);
  });
  it('no rate on the load: costs still shown, no net; no price: no dollars', () => {
    const [a] = loadInsights(run, result, story.fillups, [{ ...story.load, rate: null }], costs());
    expect(a!.net).toBeNull();
    expect(a!.fuel).toBeGreaterThan(0);
    const [b] = loadInsights(run, result, [], [story.load], costs());
    expect(b!.fuel).toBeNull();
    expect(b!.flags.join(' ')).toMatch(/No fill-up price/);
  });
});

describe('the costs the owner types', () => {
  it('reads dollars, rejects nonsense', () => {
    expect(parseUsd('$1,200')).toEqual({ ok: true, value: 1200 });
    expect(parseUsd('  ')).toEqual({ ok: true, value: null });
    expect(parseUsd('-5').ok).toBe(false);
    expect(parseUsd('abc').ok).toBe(false);
    expect(parseUsd('1e9').ok).toBe(false);
  });
  it('is saved, survives a reload, and a bad stored value falls back to zero', () => {
    const m = new Map<string, string>();
    const storage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
    createCostStore(storage).set(costs({ maintPerMile: 0.12, defPerGal: 3.2, tolls: { L1: 14 } }));
    const again = createCostStore(storage).get();
    expect(again).toMatchObject({ maintPerMile: 0.12, defPerGal: 3.2, tolls: { L1: 14 } });
    expect(parseCosts({ maintPerMile: -3, fixedWeekly: { insurance: 'x' }, tolls: { a: -1, b: 5 } })).toMatchObject({ maintPerMile: 0, tolls: { b: 5 } });
    expect(parseCosts('nope')).toEqual(defaultCosts());
  });
});
