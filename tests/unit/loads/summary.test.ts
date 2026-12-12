import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { barMiles, placeOf, truckMilesOf } from '../../../src/loads/summary';
import { ratePerMile } from '../../../src/loads/format';

const stop = (address: string | null) => ({ when: null, address, zip: null });

describe('placeOf', () => {
  it('takes the city after the street words', () => {
    expect(placeOf(stop('80 COUNTY RD JERSEY CITY, NJ 07097'))).toEqual({ city: 'Jersey City', state: 'NJ', zip: '07097' });
    expect(placeOf(stop('2201 E COLLEGE AVE OAK CREEK, WI 53154'))).toEqual({ city: 'Oak Creek', state: 'WI', zip: '53154' });
  });
  it('uses the comma when the street has one, and ignores a ZIP+4', () => {
    expect(placeOf(stop('10 Main Street, Fort Worth, TX 76102-1234'))).toEqual({ city: 'Fort Worth', state: 'TX', zip: '76102' });
  });
  it('keeps the whole text before the state when there is no street word', () => {
    expect(placeOf(stop('Memphis, TN'))).toEqual({ city: 'Memphis', state: 'TN', zip: null });
  });
  it('is null when nothing usable is there', () => {
    expect(placeOf(null)).toBeNull();
    expect(placeOf(stop(null))).toBeNull();
    expect(placeOf(stop('somewhere'))).toBeNull();
  });
});

const load = (id: string, addedAt?: string, miles = { deadhead: null as number | null, loaded: null as number | null, total: null as number | null }): Load =>
  ({ id, loadNo: id, broker: null, pickup: null, delivery: null, miles, rate: null, weight: null, equipment: null, commodity: null, addedAt });

describe('barMiles', () => {
  it('shows loaded miles, else the total, else nothing', () => {
    expect(barMiles(load('a', undefined, { deadhead: 30, loaded: 870, total: 900 }))).toBe(870);
    expect(barMiles(load('b', undefined, { deadhead: null, loaded: null, total: 640 }))).toBe(640);
    expect(barMiles(load('c'))).toBeNull();
  });
});

describe('ratePerMile', () => {
  const withRate = (rate: number | null, loaded: number | null): Load => ({ ...load('r', undefined, { deadhead: null, loaded, total: loaded }), rate });
  it('divides the rate by the miles shown on the row, to the cent', () => {
    expect(ratePerMile(withRate(2400, 870))).toBe('$2.76/mi');
    expect(ratePerMile(withRate(1000, 780))).toBe('$1.28/mi');
  });
  it('is empty without a rate or without miles', () => {
    expect(ratePerMile(withRate(null, 870))).toBe('');
    expect(ratePerMile(withRate(2400, null))).toBe('');
    expect(ratePerMile(withRate(2400, 0))).toBe('');
  });
});

describe('truckMilesOf', () => {
  const l = (miles: { deadhead: number | null; loaded: number | null; total: number | null }) => ({ miles }) as Parameters<typeof truckMilesOf>[0];
  it('the total, else loaded + deadhead, else null', () => {
    expect(truckMilesOf(l({ deadhead: 40, loaded: 700, total: 740 }))).toBe(740);
    expect(truckMilesOf(l({ deadhead: 40, loaded: 700, total: null }))).toBe(740);
    expect(truckMilesOf(l({ deadhead: null, loaded: 700, total: null }))).toBe(700);
    expect(truckMilesOf(l({ deadhead: null, loaded: null, total: null }))).toBeNull();
  });
});
