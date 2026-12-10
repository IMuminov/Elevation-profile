import { describe, expect, it } from 'vitest';
import { previewEstimate } from '../../../src/finance/fuelEstimate';
import type { Load } from '../../../src/loads/api';
import { addressesHash, buildFuelRecord, parseFuelRecord, withPrice } from '../../../src/loads/fuelRecord';

const load = (over: Partial<Load> = {}): Load => ({
  id: 'L1', loadNo: null, broker: null, rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: { when: null, address: '80 County Rd, Jersey City, NJ 07097', zip: '07097' },
  delivery: { when: null, address: '2201 E College Ave, Oak Creek, WI 53154', zip: '53154' },
  miles: { deadhead: 20, loaded: 870, total: 890 }, ...over,
});
const sim = { speedMph: 65, fuelGal: 120.5, distanceM: 870 * 1609.344, reducedFidelity: false, terrainUsableFraction: 1 };
const input = (over: Partial<Parameters<typeof buildFuelRecord>[0]> = {}) => ({
  load: load(), sim, weightLb: 70000, cruiseMph: 65, dieselPrice: 3.85, zipOnly: false, nowIso: '2026-12-09T15:00:00.000Z', ...over,
});

describe('addressesHash', () => {
  it('ignores case and spacing but changes with an address or ZIP', () => {
    const a = addressesHash(load());
    expect(addressesHash(load({ pickup: { when: 'x', address: '80  COUNTY RD, jersey city, nj 07097', zip: '07097' } }))).toBe(a);
    expect(addressesHash(load({ delivery: { when: null, address: '1 Other St, Oak Creek, WI 53154', zip: '53154' } }))).not.toBe(a);
    expect(addressesHash(load({ pickup: { when: null, address: null, zip: '07097' } }))).not.toBe(a);
  });
});

describe('buildFuelRecord', () => {
  it('uses the same gallons and cost as previewEstimate', () => {
    const r = buildFuelRecord(input());
    const p = previewEstimate({
      loadRevision: 0, routeRef: '', sim, truck: { weightLb: 70000, cruiseMph: 65 }, deadheadMiles: 20,
      dieselPriceUsd: 3.85, priceSource: '', priceDate: '', zipOnly: false,
    });
    expect(r.gallons).toBeCloseTo(p.gallons, 3);
    expect(r.costUsd).toBe((p.costCents ?? 0) / 100);
    expect(r.loadedMiles).toBeCloseTo(870, 1);
    expect(r.deadheadMiles).toBe(20);
    expect(r.mpg).toBeCloseTo(890 / p.gallons, 1);
    expect(r.pricePerGal).toBe(3.85);
    expect(r.addressesHash).toBe(addressesHash(load()));
  });

  it('saves gallons with no cost when there is no diesel price', () => {
    const r = buildFuelRecord(input({ dieselPrice: null }));
    expect(r.costUsd).toBeNull();
    expect(r.pricePerGal).toBeNull();
    expect(r.gallons).toBeGreaterThan(100);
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

describe('withPrice', () => {
  it('fills a missing cost once from the price and never touches the gallons', () => {
    const r = buildFuelRecord(input({ dieselPrice: null }));
    const priced = withPrice(r, 4);
    expect(priced.gallons).toBe(r.gallons);
    expect(priced.costUsd).toBeCloseTo(r.gallons * 4, 1);
    expect(priced.pricePerGal).toBe(4);
    expect(withPrice(priced, 5)).toBe(priced);
    expect(withPrice(r, null)).toBe(r);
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
