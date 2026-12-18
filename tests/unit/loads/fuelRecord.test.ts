import { describe, expect, it } from 'vitest';
import { previewEstimate } from '../../../src/finance/fuelEstimate';
import type { Load } from '../../../src/loads/api';
import { addressesHash, buildFuelRecord, isOutdated, loadGrossLb, parseFuelRecord, planWeather } from '../../../src/loads/fuelRecord';
import { FINANCE } from '../../../src/config';

const load = (over: Partial<Load> = {}): Load => ({
  id: 'L1', loadNo: null, broker: null, rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: { when: null, address: '100 Test Rd, Jersey City, NJ 07097', zip: '07097' },
  delivery: { when: null, address: '500 E Sample Ave, Oak Creek, WI 53154', zip: '53154' },
  miles: { deadhead: 20, loaded: 870, total: 890 }, ...over,
});
const sim = { speedMph: 65, fuelGal: 120.5, distanceM: 870 * 1609.344, reducedFidelity: false, terrainUsableFraction: 1 };
const input = (over: Partial<Parameters<typeof buildFuelRecord>[0]> = {}) => ({
  load: load(), sim, weightLb: 70000, cruiseMph: 65, zipOnly: false, nowIso: '2026-12-09T15:00:00.000Z', ...over,
});

describe('addressesHash', () => {
  it('ignores case and spacing but changes with an address or ZIP', () => {
    const a = addressesHash(load());
    expect(addressesHash(load({ pickup: { when: 'x', address: '100  TEST RD, jersey city, nj 07097', zip: '07097' } }))).toBe(a);
    expect(addressesHash(load({ delivery: { when: null, address: '1 Other St, Oak Creek, WI 53154', zip: '53154' } }))).not.toBe(a);
    expect(addressesHash(load({ pickup: { when: null, address: null, zip: '07097' } }))).not.toBe(a);
  });
});

describe('buildFuelRecord', () => {
  it('uses the same gallons as previewEstimate and saves no price', () => {
    const r = buildFuelRecord(input());
    const p = previewEstimate({
      loadRevision: 0, routeRef: '', sim, truck: { weightLb: 70000, cruiseMph: 65 }, deadheadMiles: 20,
      dieselPriceUsd: null, priceSource: '', priceDate: '', zipOnly: false,
    });
    expect(r.gallons).toBeCloseTo(p.gallons, 3);
    expect(r.costUsd).toBeNull();
    expect(r.loadedMiles).toBeCloseTo(870, 1);
    expect(r.deadheadMiles).toBe(20);
    expect(r.mpg).toBeCloseTo(890 / p.gallons, 1);
    expect(r.pricePerGal).toBeNull();
    expect(r.addressesHash).toBe(addressesHash(load()));
  });

  it('marks ZIP-only and reduced-fidelity estimates approximate', () => {
    expect(buildFuelRecord(input()).approximate).toBe(false);
    expect(buildFuelRecord(input({ zipOnly: true })).approximate).toBe(true);
    expect(buildFuelRecord(input({ sim: { ...sim, reducedFidelity: true } })).approximate).toBe(true);
  });

  it('adds no deadhead fuel when the load has none', () => {
    const r = buildFuelRecord(input({ load: load({ miles: { deadhead: null, loaded: 870, total: 870 } }) }));
    expect(r.deadheadMiles).toBe(0);
    expect(r.gallons).toBeCloseTo(120.5, 3);
  });
});

describe('parseFuelRecord', () => {
  it('round-trips a record and drops malformed ones', () => {
    const r = buildFuelRecord(input());
    expect(parseFuelRecord(JSON.parse(JSON.stringify(r)))).toEqual(r);
    expect(parseFuelRecord({ ...r, gallons: 'x' })).toBeNull();
    expect(parseFuelRecord({ ...r, v: 2 })).toBeNull();
    expect(parseFuelRecord(null)).toBeNull();
  });
});

describe('loadGrossLb / isOutdated (model audit M1)', () => {
  it('adds the cargo read from the weight text to the 35,000 lb tare', () => {
    expect(loadGrossLb({ weight: '42,000 lbs' })).toEqual({ lb: 77000, assumed: false });
    expect(loadGrossLb({ weight: '19.5 tons' })).toEqual({ lb: 74000, assumed: false });
    expect(loadGrossLb({ weight: null })).toEqual({ lb: 55000, assumed: true });
    expect(loadGrossLb({ weight: '40000-44000 lbs' })).toEqual({ lb: 55000, assumed: true });
  });
  it('flags a record made at another weight or with an older model', () => {
    const r = buildFuelRecord(input({ weightLb: 77000 }));
    expect(isOutdated(r, { weight: '42000 lb' })).toBe(false);
    expect(isOutdated(r, { weight: '10000 lb' })).toBe(true);
    expect(isOutdated({ ...r, modelVersion: 'old' }, { weight: '42000 lb' })).toBe(true);
  });
});

describe('planWeather (the weather in the saved plan, 2026-12-18)', () => {
  it('tags the model version with the weather, which still counts as the current model', () => {
    const base = input({ weightLb: 77000 });
    const wx = buildFuelRecord({ ...base, sim: { ...base.sim, weather: true } });
    const still = buildFuelRecord({ ...base, sim: { ...base.sim, weather: false } });
    const before = buildFuelRecord(base);
    expect(wx.modelVersion).toBe(FINANCE.fuelModelVersion + FINANCE.fuelWeatherTag.weather);
    expect([planWeather(wx), planWeather(still), planWeather(before)]).toEqual(['weather', 'still', 'before']);
    for (const r of [wx, still, before]) expect(isOutdated(r, { weight: '42000 lb' })).toBe(false);
    expect(isOutdated({ ...wx, modelVersion: 'old+wx' }, { weight: '42000 lb' })).toBe(true);
    expect(parseFuelRecord(JSON.parse(JSON.stringify(wx)))?.modelVersion).toBe(wx.modelVersion);
  });
});
