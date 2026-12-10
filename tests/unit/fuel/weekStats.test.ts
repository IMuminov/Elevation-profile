import { describe, expect, it } from 'vitest';
import { savedMetrics } from '../../../src/fuel/savedMetrics';
import { weekFuel } from '../../../src/fuel/weekStats';
import type { Load } from '../../../src/loads/api';
import type { FuelRecord } from '../../../src/loads/fuelRecord';
import { groupByWeek } from '../../../src/loads/weeks';
import type { Metric } from '../../../src/truck/ui/viewModel';

const load = (id: string, when: string): Load => ({
  id, loadNo: null, broker: null, rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: { when, address: null, zip: null }, delivery: { when, address: null, zip: null }, miles: null,
} as unknown as Load);
const rec = (id: string, over: Partial<FuelRecord> = {}): FuelRecord => ({
  v: 1, loadId: id, addressesHash: 'h', gallons: 100, loadedMiles: 650, deadheadMiles: 50, mpg: 7, pricePerGal: 4, costUsd: 400,
  cruiseMph: 65, weightLb: 70000, modelVersion: 'm', approximate: false, calculatedAt: '2026-12-09T15:00:00.000Z', ...over,
});

describe('weekFuel', () => {
  const week = () => groupByWeek([load('A', '12-08-2026'), load('B', '12-09-2026'), load('C', '12-10-2026')], new Map(), Date.UTC(2026, 11, 9))[0]!;

  it('adds up the saved estimates of the loads that have one and ignores the rest', () => {
    const f = weekFuel(week(), new Map([['A', rec('A')], ['B', rec('B', { gallons: 50, loadedMiles: 300, deadheadMiles: 0, costUsd: 200 })]]));
    expect(f).toMatchObject({ estimated: 2, gallons: 150, miles: 1000, costUsd: 600 });
    expect(f.mpg).toBeCloseTo(1000 / 150, 6);
  });
  it('has no cost while no record has a price, and no mpg with no records', () => {
    expect(weekFuel(week(), new Map([['A', rec('A', { costUsd: null })]])).costUsd).toBeNull();
    expect(weekFuel(week(), new Map())).toMatchObject({ estimated: 0, gallons: 0, mpg: null, costUsd: null });
  });
  it('sums to the cost the Loads page shows for the week (Week.fuelUsd)', () => {
    const records = new Map([['A', rec('A')], ['C', rec('C', { costUsd: 123.5 })]]);
    const w = groupByWeek([load('A', '12-08-2026'), load('C', '12-10-2026')], records, Date.UTC(2026, 11, 9))[0]!;
    expect(weekFuel(w, records).costUsd).toBe(w.fuelUsd);
  });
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
