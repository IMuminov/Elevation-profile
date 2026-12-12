import { describe, expect, it } from 'vitest';
import { buildEstimateBody, previewEstimate, type EstimateInput } from '../../../src/finance/fuelEstimate';

const base: EstimateInput = {
  loadRevision: 3, routeRef: 'route-1',
  sim: { speedMph: 69, fuelGal: 100, distanceM: 870 * 1609.344, reducedFidelity: false, terrainUsableFraction: 1 },
  truck: { weightLb: 55000, cruiseMph: 69 }, deadheadMiles: 0, dieselPriceUsd: 4.3, priceSource: 'Truck settings (entered)',
  priceDate: '2026-12-09', zipOnly: false,
};

describe('fuel estimate payload', () => {
  it('cost = gallons × price; mapped miles are used directly', () => {
    const p = previewEstimate(base);
    expect(p.loadedMiles).toBeCloseTo(870, 6);
    expect(p.costCents).toBe(43000);
    expect(p.priceMilli).toBe(4300);
  });
  it('adds deadhead fuel at 7.75 mpg, kept separate in the saved scenario', () => {
    const b = buildEstimateBody({ ...base, deadheadMiles: 155 });
    expect(b.gallons).toBe(120);
    expect(b.scenario).toMatchObject({ loadedGallons: 100, deadheadGallons: 20, odometerCorrection: false, idleGallons: 0, weightLb: 55000, speedMph: 69 });
    expect(b.deadhead_miles).toBe(155);
  });
  it('uses the MPG measured from the fill-ups for deadhead, and adds the engine hours\' idle to the loaded miles', () => {
    const b = buildEstimateBody({ ...base, deadheadMiles: 130, deadheadMpg: 6.5, idleGalPerMile: 0.0135 });
    expect(b.scenario).toMatchObject({ deadheadGallons: 20, deadheadMethod: 'miles / 6.5 mpg', idleGallons: Math.round(870 * 0.0135 * 1000) / 1000 });
    expect(b.gallons).toBeCloseTo(100 + 20 + 870 * 0.0135, 3);
  });
  it('without a price: gallons only, cost pending (no price fields)', () => {
    const b = buildEstimateBody({ ...base, dieselPriceUsd: null });
    expect(b.price_milli).toBeUndefined();
    expect(b.gallons).toBe(100);
    expect(previewEstimate({ ...base, dieselPriceUsd: null }).costCents).toBeNull();
  });
  it('ZIP-only routes and reduced terrain fidelity are labelled approximate', () => {
    expect(buildEstimateBody({ ...base, zipOnly: true }).approximate).toBe(true);
    expect(buildEstimateBody({ ...base, sim: { ...base.sim, reducedFidelity: true } }).terrain_quality).toBe('reduced');
    expect(buildEstimateBody(base).approximate).toBe(false);
  });
});
