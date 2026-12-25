import { describe, expect, it } from 'vitest';
import type { Load, Stop } from '../../../src/loads/api';
import { navTarget } from '../../../src/loads/navigate';

// made-up addresses
const stop = (street: string | null, city: string, state: string, zip: string): Stop => ({ when: null, address: `${street ?? ''} ${city}, ${state} ${zip}`, zip, street, city, state });
const LOAD: Load = {
  id: 'N1', loadNo: 'N1', broker: null, pickup: stop('100 Test Rd', 'Dallas', 'TX', '75201'), delivery: stop('5 Sample & Son Ave #2', 'Atlanta', 'GA', '30303'),
  miles: { deadhead: 0, loaded: 780, total: 780 }, rate: null, weight: null, equipment: null, commodity: null,
};
const dest = (url: string | undefined): string | null => new URL(url ?? '').searchParams.get('destination');

describe('navTarget', () => {
  it('goes to the pickup before the load is picked up', () => {
    const t = navTarget(LOAD, 'booked');
    expect(t).toMatchObject({ stop: 'pickup', name: 'Dallas' });
    expect(dest(t?.url)).toBe('100 Test Rd, Dallas, TX 75201');
  });
  it('goes to the delivery once loaded, by the status or the Picked up tap; the address survives the link', () => {
    for (const t of [navTarget(LOAD, 'loaded'), navTarget(LOAD, 'at-delivery'), navTarget({ ...LOAD, pickedUpAt: '2026-12-09T15:00:00Z' }, null)]) {
      expect(t?.name).toBe('Atlanta');
      expect(dest(t?.url)).toBe('5 Sample & Son Ave #2, Atlanta, GA 30303');
    }
  });
  it('asks Google Maps to start driving, from where the device is', () => {
    const q = new URL(navTarget(LOAD, 'loaded')!.url).searchParams;
    expect([q.get('api'), q.get('travelmode'), q.get('dir_action'), q.get('origin')]).toEqual(['1', 'driving', 'navigate', null]);
  });
  it('is nothing without a load or an address', () => {
    expect(navTarget(null, null)).toBeNull();
    expect(navTarget({ ...LOAD, delivery: null }, 'loaded')).toBeNull();
  });
});
