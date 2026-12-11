import { describe, expect, it } from 'vitest';
import { savedMetrics } from '../../../src/fuel/savedMetrics';
import type { FuelRecord } from '../../../src/loads/fuelRecord';
import type { Metric } from '../../../src/truck/ui/viewModel';

const rec = (id: string, over: Partial<FuelRecord> = {}): FuelRecord => ({
  v: 1, loadId: id, addressesHash: 'h', gallons: 100, loadedMiles: 650, deadheadMiles: 50, mpg: 7, pricePerGal: 4, costUsd: 400,
  cruiseMph: 65, weightLb: 70000, modelVersion: 'm', approximate: false, calculatedAt: '2026-12-09T15:00:00.000Z', ...over,
});

describe('savedMetrics', () => {
  const m = (id: Metric['id'], value = 'x'): Metric => ({ id, label: id, value, unit: '', note: 'forecast', empty: false });
  const base = [m('tripCost'), m('totalFuel'), m('tripMpg'), m('terrainImpact', 'keep')];

  it('replaces cost, gallons and mpg by the saved ones and leaves the rest', () => {
    const out = savedMetrics(base, rec('A', { gallons: 80, mpg: 6.9, costUsd: 298, pricePerGal: 3.85 }));
    expect(out.find((x) => x.id === 'tripCost')).toMatchObject({ value: '$298', note: 'Saved with the load · $3.85/gal' });
    expect(out.find((x) => x.id === 'totalFuel')).toMatchObject({ value: '80.0', unit: 'gal' });
    expect(out.find((x) => x.id === 'tripMpg')).toMatchObject({ value: '6.9', unit: 'mpg' });
    expect(out.find((x) => x.id === 'terrainImpact')?.value).toBe('keep');
  });
  it('keeps the forecast cost while the record has no price', () => {
    expect(savedMetrics(base, rec('A', { costUsd: null, pricePerGal: null })).find((x) => x.id === 'tripCost')?.note).toBe('forecast');
  });
});
