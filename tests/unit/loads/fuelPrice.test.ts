import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { priceRecord, tripEndMs } from '../../../src/loads/fuelPrice';
import type { FuelRecord } from '../../../src/loads/fuelRecord';

const fill = (iso: string, gallons: number, pricePerGal: number): Fillup => ({
  id: iso, gallons, pricePerGal, totalUsd: gallons * pricePerGal, retailPerGal: null, receiptNo: null, odometer: null,
  when: iso, whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: iso,
});
const stops = (pu: string | null, del: string | null): Pick<Load, 'pickup' | 'delivery'> => ({
  pickup: { when: pu, address: '80 County Rd, Jersey City, NJ 07097', zip: '07097', state: 'NJ' },
  delivery: { when: del, address: '2201 E College Ave, Oak Creek, WI 53154', zip: '53154', state: 'WI' },
});
const rec: FuelRecord = {
  v: 1, loadId: 'L1', addressesHash: 'h', gallons: 100, loadedMiles: 700, deadheadMiles: 0, mpg: 7, pricePerGal: null, costUsd: null,
  cruiseMph: 65, weightLb: 70000, modelVersion: 'm', approximate: false, calculatedAt: '2026-12-05T00:00:00Z',
};
const fills = [fill('2026-11-20T12:00:00Z', 100, 3.5), fill('2026-12-04T12:00:00Z', 100, 4.2), fill('2026-12-09T12:00:00Z', 100, 3.9)];

describe('tripEndMs', () => {
  it('is the delivery date and time in the delivery state\'s zone, else the pickup, else null', () => {
    expect(tripEndMs(stops('12/06/2026 08:00', '12/09/2026 14:00'))).toBe(Date.parse('2026-12-09T20:00:00Z')); // CST
    expect(tripEndMs(stops('12/06/2026 08:00', null))).toBe(Date.parse('2026-12-06T13:00:00Z')); // EST, its only time
    expect(tripEndMs(stops(null, null))).toBeNull();
  });
});

describe('priceRecord', () => {
  it('prices the saved gallons at the fill-ups of the 7 days before the delivery', () => {
    const r = priceRecord(rec, stops('12/06/2026', '12/08/2026 10:00'), fills, Date.parse('2026-12-11T00:00:00Z'));
    expect(r.pricePerGal).toBe(4.2); // only the Dec 4 fill-up: Dec 9 is after the delivery
    expect(r.costUsd).toBe(420);
    expect(r.gallons).toBe(100);
    expect(r.priceBasis?.method).toBe('window');
  });

  it('a delivery after a later fill-up gets it in the average', () => {
    const r = priceRecord(rec, stops('12/06/2026', '12/09/2026 14:00'), fills, Date.parse('2026-12-11T00:00:00Z'));
    expect(r.pricePerGal).toBe(4.05);
    expect(r.costUsd).toBe(405);
  });

  it('uses today without a load or a date, and has no cost without fill-ups', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    expect(priceRecord(rec, undefined, fills, now).pricePerGal).toBe(4.05);
    expect(priceRecord(rec, stops(null, null), fills, now).pricePerGal).toBe(4.05);
    const none = priceRecord({ ...rec, pricePerGal: 4, costUsd: 400 }, undefined, [], now);
    expect([none.pricePerGal, none.costUsd, none.priceBasis]).toEqual([null, null, null]);
  });
});
