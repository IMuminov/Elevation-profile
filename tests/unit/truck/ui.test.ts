import { describe, expect, it } from 'vitest';
import { calibrateMeasuredFlat } from '../../../src/truck/physics/calibration';
import { defaultProfile } from '../../../src/truck/physics/profile';
import { lbToKg } from '../../../src/truck/physics/units';
import {
  createSettingsStore, defaultSettings, parseSettings, profileFromSettings, validateField,
} from '../../../src/truck/state/truckSettings';
import {
  fmtGal, fmtHm, fmtMoneyDelta, fmtMpg, fmtSignedGal, fmtTimeDelta, fmtUsd,
} from '../../../src/truck/ui/format';
import { buildMetrics, fuelOnlySentence, hasGpsFix, qualityIndicator, type MetricInputs } from '../../../src/truck/ui/viewModel';
import type { Scenario } from '../../../src/truck/simulation';
import type { RouteSimulation } from '../../../src/truck/simulation/types';
import type { LiveResult } from '../../../src/truck/live/livePrediction';
import { elevationVersion, routeKey } from '../../../src/truck/ui/forecast';
import type { Profile, Route } from '../../../src/types';

const BAD = [NaN, Infinity, -Infinity, null, undefined];

describe('formatters never print NaN, Infinity or negative fuel', () => {
  it('safe on bad input', () => {
    for (const x of BAD) {
      for (const f of [fmtMpg, fmtGal, fmtUsd, fmtSignedGal, fmtHm]) expect(f(x as number | null)).toBe('—');
    }
    expect(fmtGal(-3)).toBe('—');
    expect(fmtMpg(0)).toBe('—');
    expect(fmtMpg(250)).toBe('—');
    expect(fmtHm(-5)).toBe('—');
  });
  it('values', () => {
    expect(fmtMpg(7.96)).toBe('8.0');
    expect(fmtGal(62.5)).toBe('62.5');
    expect(fmtGal(1234.4)).toBe('1,234');
    expect(fmtUsd(24)).toBe('$24.00');
    expect(fmtUsd(1234.5)).toBe('$1,235');
    expect(fmtUsd(-3)).toBe('−$3.00');
    expect(fmtSignedGal(6.24)).toBe('+6.2 gal');
    expect(fmtSignedGal(-1.14)).toBe('−1.1 gal');
    expect(fmtSignedGal(0.01)).toBe('0 gal');
    expect(fmtHm(7 * 3600 + 9 * 60)).toBe('7 h 09 min');
    expect(fmtHm(1200)).toBe('20 min');
  });
  it('deltas carry a tone and handle near-zero differences', () => {
    expect(fmtTimeDelta(33 * 60)).toEqual({ text: '33 minutes more driving', tone: 'bad' });
    expect(fmtTimeDelta(-20 * 60)).toEqual({ text: '20 minutes less driving', tone: 'good' });
    expect(fmtTimeDelta(10).text).toBe('about the same time');
    expect(fmtTimeDelta(NaN).text).toBe('—');
    expect(fmtMoneyDelta(24)).toEqual({ text: '$24.00 saved', tone: 'good' });
    expect(fmtMoneyDelta(-16)).toEqual({ text: '$16.00 extra', tone: 'bad' });
    expect(fmtMoneyDelta(0.1).text).toBe('about the same fuel cost');
  });
});

describe('settings validation and persistence', () => {
  it('validates ranges, optional fields and formats', () => {
    expect(validateField('weightLb', '55,000')).toEqual({ ok: true, value: 55_000 });
    expect(validateField('hourlyTimeValue', '$45')).toEqual({ ok: true, value: 45 });
    expect(validateField('hourlyTimeValue', '')).toEqual({ ok: true, value: null });
    expect(validateField('weightLb', '')).toMatchObject({ ok: false });
    expect(validateField('weightLb', '5')).toMatchObject({ ok: false });
    expect(validateField('typicalMpg', 'abc')).toMatchObject({ ok: false });
    expect(validateField('cruiseMph', '120')).toMatchObject({ ok: false });
    expect(validateField('typicalMpg', 'Infinity')).toMatchObject({ ok: false });
  });
  it('defaults: 55,000 lb, 7.75 MPG, 69 mph, and no diesel price setting (it comes from the fill-ups)', () => {
    const d = defaultSettings();
    expect([d.weightLb, d.typicalMpg, d.cruiseMph]).toEqual([55_000, 7.75, 69]);
    expect('dieselPrice' in d).toBe(false);
  });
  it('parse falls back per field and keeps the slider inside its range', () => {
    const s = parseSettings({ weightLb: 'x', typicalMpg: 9, cruiseMph: 500, dieselPrice: 4.1, minSpeedMph: 80, maxSpeedMph: 60, selectedMph: 85 });
    expect(s.weightLb).toBe(55_000);
    expect(s.typicalMpg).toBe(9);
    expect(s.cruiseMph).toBe(69);
    expect('dieselPrice' in s).toBe(false); // an old saved price is dropped
    expect([s.minSpeedMph, s.maxSpeedMph]).toEqual([55, 75]);
    expect(s.selectedMph).toBe(75);
    expect(parseSettings(null)).toEqual(defaultSettings());
  });
  it('persists across stores, resets, and survives broken storage', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const a = createSettingsStore(storage);
    a.set({ weightLb: 60_000, hourlyTimeValue: 30 });
    const b = createSettingsStore(storage);
    expect(b.get().weightLb).toBe(60_000);
    expect(b.get().hourlyTimeValue).toBe(30);
    b.reset();
    expect(createSettingsStore(storage).get()).toEqual(defaultSettings());
    mem.set('ep:truck:settings:v1', '{not json');
    expect(createSettingsStore(storage).get()).toEqual(defaultSettings());
    expect(createSettingsStore(null).get()).toEqual(defaultSettings());
  });
  it('weight changes the profile mass; historical MPG is never a flat reference unless asked', () => {
    const s = { ...defaultSettings(), weightLb: 70_000 };
    const p = profileFromSettings(s).profile;
    expect(p.massKg).toBeCloseTo(lbToKg(70_000), 6);
    expect(p.calibration).toMatchObject({ mode: 'historicalTrip', mpg: 7.75, massKg: null, isFlatReference: false });
    const custom = profileFromSettings({ ...s, typicalMpg: 8.5 }).profile;
    expect(custom.calibration).toMatchObject({ mode: 'historicalTrip', mpg: 8.5, miles: null });
    expect(custom.efficiency).toEqual(p.efficiency);
    const flat = profileFromSettings({ ...s, truck: 'freightliner', flatReference: true });
    expect(flat.profile.calibration.isFlatReference).toBe(true);
    expect(flat.note).toBeNull();
    const ref = calibrateMeasuredFlat({ ...defaultProfile(), massKg: lbToKg(70_000) }, { speedMph: 70, mpg: 8, massKg: lbToKg(70_000) });
    expect(ref.ok).toBe(true);
  });
});

function fakeSim(over: Partial<RouteSimulation['coverage']> = {}, status: RouteSimulation['status'] = 'complete'): RouteSimulation {
  return {
    status, distance: new Float64Array(2), timeS: new Float64Array(2), fuelGal: new Float64Array(2), speedMps: new Float64Array(2),
    totals: { distanceM: 100_000, movingTimeS: 4000, fuelGal: 12, mpg: 5.2, avgSpeedMps: 25, maxOverLimitMps: 0 },
    powerLimitedSpans: [], brakingSpans: [], serviceBrakeSpans: [],
    coverage: { terrainUsableFraction: 1, unavailableM: 0, lowQualityM: 0, reducedFidelity: false, speedLimitKnownFraction: 0, hypotheticalTarget: true, ...over },
    etaLabel: '', targetSpeedMps: 31, initialSpeedMps: 31, qualityCounts: { reliable: 1, estimated: 0, low: 0, unavailable: 0 },
  };
}
const scenario = (sim = fakeSim()): Scenario => ({
  speedMph: 70, targetMph: 70, fuelGal: sim.totals.fuelGal, timeS: sim.totals.movingTimeS, achievedAvgMph: 56, mpg: sim.totals.mpg,
  hypothetical: true, complete: sim.status === 'complete', sim,
});
const inputs = (o: Partial<MetricInputs> = {}): MetricInputs => ({
  reference: null, impact: null, live: null, liveOn: false, updated: null, remaining: null, dieselPrice: null, computing: false, ...o,
});

describe('six primary metrics', () => {
  it('always exactly six, with empty states and no NaN text', () => {
    const m = buildMetrics(inputs());
    expect(m.map((x) => x.id)).toEqual(['currentMpg', 'tripMpg', 'totalFuel', 'currentSpeed', 'tripCost', 'terrainImpact']);
    for (const x of m) expect(`${x.value} ${x.unit} ${x.note}`).not.toMatch(/NaN|Infinity|undefined|null/);
    expect(m[0]!.note).toMatch(/Start driving/);
    expect(m.every((x) => x.empty)).toBe(true);
  });
  it('current speed shows live mph from the GPS fix', () => {
    const live = { accepted: true, quality: 'high', state: 'cruising', fuelGalPerH: 5, mpg: 7, speedMps: 29.0576, accelMps2: 0, gradeFraction: 0, dtS: 1, restarted: false } as unknown as LiveResult;
    const sp = buildMetrics(inputs({ live, liveOn: true }))[3]!;
    expect(sp).toMatchObject({ id: 'currentSpeed', label: 'Current speed', value: '65.00', unit: 'mph', empty: false });
  });
  it('forecast values, cost needs a price, terrain impact has a plain-language meaning', () => {
    const ref = scenario();
    const impact = { fuelGal: 1.2, timeS: 60, fuelFraction: 0.1, comparedDistanceM: 1, complete: true, label: '' };
    const none = buildMetrics(inputs({ reference: ref, impact }));
    expect(none[1]!.value).toBe('5.2');
    expect(none[2]!.value).toBe('12.0');
    expect(none[4]!.value).toBe('—');
    expect(none[4]!.note).toMatch(/fill-up/i);
    expect(none[5]!.value).toBe('+1.2 gal');
    expect(none[5]!.note).toMatch(/Hills add about 1\.2 gal/);
    const priced = buildMetrics(inputs({ reference: ref, impact: { ...impact, fuelGal: -0.8 }, dieselPrice: 4 }));
    expect(priced[4]!.value).toBe('$48.00');
    expect(priced[5]!.value).toBe('−0.8 gal');
    expect(priced[5]!.note).toMatch(/saves/);
  });
  it('current MPG: coasting, stopped and live values', () => {
    const live = (o: Partial<LiveResult>): LiveResult => ({
      accepted: true, quality: 'good', state: 'cruising' as LiveResult['state'], fuelGalPerH: 8, mpg: 7.5, speedMps: 30, accelMps2: 0,
      gradeFraction: 0, dtS: 1, restarted: false, ...o,
    });
    expect(buildMetrics(inputs({ liveOn: true, live: live({}) }))[0]!.value).toBe('7.5');
    expect(buildMetrics(inputs({ liveOn: true, live: live({ mpg: null, state: 'coasting' as LiveResult['state'] }) }))[0]!.value).toBe('Coasting');
    expect(buildMetrics(inputs({ liveOn: true, live: live({ accepted: false }) }))[0]!.value).toBe('—');
    expect(buildMetrics(inputs({ liveOn: true, live: live({ mpg: Infinity }) }))[0]!.value).toBe('—');
  });
  it('negative or non-finite fuel is never shown', () => {
    const bad = scenario({ ...fakeSim(), totals: { ...fakeSim().totals, fuelGal: -4, mpg: NaN } });
    const m = buildMetrics(inputs({ reference: bad, dieselPrice: 4 }));
    expect(m[1]!.value).toBe('—');
    expect(m[2]!.value).toBe('—');
    expect(m[4]!.value).toBe('—');
  });
});

describe('quality indicator and fuel-only sentence', () => {
  it('levels', () => {
    expect(qualityIndicator(null, null).level).toBe('none');
    expect(qualityIndicator(scenario(), null).level).toBe('good');
    expect(qualityIndicator(scenario(fakeSim({ terrainUsableFraction: 0.5 })), null).level).toBe('poor');
    expect(qualityIndicator(scenario(fakeSim({}, 'stalled')), null).level).toBe('poor');
    expect(qualityIndicator(scenario(fakeSim({ lowQualityM: 50_000 })), null).level).toBe('limited');
  });
  it('sentences for every sign combination', () => {
    expect(fuelOnlySentence(70, 65, 6, 33 * 60)).toBe('At 65 mph you could save 6.0 gal of fuel and spend 33 minutes more driving than at 70 mph.');
    expect(fuelOnlySentence(70, 75, -6, -20 * 60)).toBe('At 75 mph you could use 6.0 gal more fuel and spend 20 minutes less driving than at 70 mph.');
    expect(fuelOnlySentence(70, 69, 0, 5)).toBe('At 69 mph you could use about the same fuel with about the same driving time as at 70 mph.');
    expect(fuelOnlySentence(70, 70, 0, 0)).toMatch(/normal cruising speed/);
  });
});

describe('route and elevation identity', () => {
  const route = (d: number): Route => ({ coordinates: [[0, 0], [1, 1]], distance: d, duration: 10, provider: 'valhalla' });
  it('differs when the route differs', () => {
    expect(routeKey(route(1000))).toBe(routeKey(route(1000)));
    expect(routeKey(route(1000))).not.toBe(routeKey(route(2000)));
  });
  it('elevation version follows the profile data', () => {
    const p = (e: number): Profile => ({
      points: [0, 1, 2, 3].map((i) => ({ d: i * 100, lng: 0, lat: 0, eRaw: e + i, e: e + i, grade: 0 })), step: 100, demZoom: 12,
      stats: {} as Profile['stats'], climbs: [], descents: [], steepSections: [],
    });
    expect(elevationVersion(p(10))).toBe(elevationVersion(p(10)));
    expect(elevationVersion(p(10))).not.toBe(elevationVersion(p(20)));
  });
});

describe('hasGpsFix', () => {
  it('only an accepted, available reading is a fix', () => {
    const live = { accepted: true, state: 'propulsion' } as unknown as LiveResult;
    expect(hasGpsFix(null)).toBe(false);
    expect(hasGpsFix(live)).toBe(true);
    expect(hasGpsFix({ ...live, accepted: false })).toBe(false);
    expect(hasGpsFix({ ...live, state: 'unavailable' })).toBe(false);
  });
});
