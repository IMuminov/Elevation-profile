import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { barMiles, placeOf } from '../../../src/loads/summary';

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
