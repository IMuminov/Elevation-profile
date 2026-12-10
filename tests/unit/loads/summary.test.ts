import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { barMiles, newestFirst, pickupTime, placeOf } from '../../../src/loads/summary';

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

const picks = (id: string, when: string | null, addedAt?: string): Load => ({ ...load(id, addedAt), pickup: { when, address: null, zip: null } });

describe('pickupTime', () => {
  it('reads the date the message writes, month first, with or without a time', () => {
    expect(pickupTime(picks('a', '12-06-2026 asap'))).toBe(Date.UTC(2026, 11, 6));
    expect(pickupTime(picks('b', '12/08/26 @ 21:00'))).toBe(Date.UTC(2026, 11, 8, 21, 0));
  });
  it('is null with no date', () => {
    expect(pickupTime(picks('c', 'asap'))).toBeNull();
    expect(pickupTime(picks('d', null))).toBeNull();
    expect(pickupTime(picks('e', '13-45-2026'))).toBeNull();
  });
});

describe('newestFirst', () => {
  it('orders by pickup date, newest first, whatever the saved time; undated loads last by saved time', () => {
    const input = [
      picks('dec1', '12-01-2026', '2026-12-10T16:00:00Z'), picks('nodate', 'asap', '2026-12-09T00:00:00Z'), picks('dec8-late', '12/08/26 @ 21:00'),
      picks('dec6', '12-06-2026 asap'), picks('dec8-early', '12/08/2026 @ 08:00'), picks('nodate-new', null, '2026-12-10T00:00:00Z'),
    ];
    expect(newestFirst(input).map((l) => l.id)).toEqual(['dec8-late', 'dec8-early', 'dec6', 'dec1', 'nodate-new', 'nodate']);
    expect(input[0]!.id).toBe('dec1');
  });
});

describe('barMiles', () => {
  it('shows loaded miles, else the total, else nothing', () => {
    expect(barMiles(load('a', undefined, { deadhead: 30, loaded: 870, total: 900 }))).toBe(870);
    expect(barMiles(load('b', undefined, { deadhead: null, loaded: null, total: 640 }))).toBe(640);
    expect(barMiles(load('c'))).toBeNull();
  });
});
