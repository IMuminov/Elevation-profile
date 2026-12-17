import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { parseStops, stopKey, stopsAlongRoute, storeNumberIn, visitedStops, type TruckStop } from '../../../src/stops/truckStops';
import type { LngLat } from '../../../src/types';

const stop = (ref: string, lngLat: LngLat, brand: TruckStop['brand'] = 'pilot'): TruckStop => ({
  ref, brand, name: 'Pilot Travel Center', lngLat, street: '', city: 'Town', state: 'NE',
});
const fill = (id: string, lat: number | null, lng: number | null, label: string | null = null): Fillup => ({
  id, gallons: 100, pricePerGal: 3.5, totalUsd: 350, retailPerGal: null, receiptNo: null, odometer: null,
  when: `2026-12-0${id}T10:00`, whenIsNow: false, location: { lat, lng, label }, addedAt: '',
});
// due east along 41°N: ~84 km per degree of longitude there
const ROUTE: LngLat[] = [[-100, 41], [-99, 41], [-98, 41]];

describe('parseStops', () => {
  it('reads rows, drops broken ones', () => {
    const s = parseStops({ stops: [[-98.3, 40.9, '123', 'P', 'Pilot Travel Center', '1 Main', 'Grand Island', 'NE'], [1, 2, 'x', 'Q'], ['a'], [-200, 0, '1', 'F']] });
    expect(s).toEqual([{ ref: '123', brand: 'pilot', name: 'Pilot Travel Center', lngLat: [-98.3, 40.9], street: '1 Main', city: 'Grand Island', state: 'NE' }]);
    expect(parseStops(null)).toEqual([]);
  });
  it('reads the bundled list', () => {
    const raw: unknown = JSON.parse(readFileSync(new URL('../../../public/stops/pilot-flying-j.json', import.meta.url), 'utf8'));
    const all = parseStops(raw);
    expect(all.length).toBeGreaterThan(500);
    expect(new Set(all.map((s) => s.brand))).toEqual(new Set(['pilot', 'flyingj']));
  });
});

describe('stopsAlongRoute', () => {
  it('keeps the stops inside the corridor, in driving order, with along and off distances', () => {
    const near = stop('1', [-98.5, 41.005]); // ~560 m north of the line, ~126 km along
    const first = stop('2', [-99.9, 40.999]);
    const far = stop('3', [-99, 41.1]); // ~11 km off
    const beyond = stop('4', [-97.9, 41]); // past the end, ~8 km
    const out = stopsAlongRoute(ROUTE, [near, far, first, beyond], 1600);
    expect(out.map((o) => o.stop.ref)).toEqual(['2', '1']);
    expect(out[1]!.offM).toBeGreaterThan(500);
    expect(out[1]!.offM).toBeLessThan(620);
    expect(out[1]!.alongM / 1000).toBeCloseTo(126, 0);
  });
  it('is empty without a route or stops', () => {
    expect(stopsAlongRoute([[-100, 41]], [stop('1', [-100, 41])], 1600)).toEqual([]);
    expect(stopsAlongRoute(ROUTE, [], 1600)).toEqual([]);
  });
});

describe('storeNumberIn', () => {
  it('finds a store number after the brand', () => {
    expect(storeNumberIn('Pilot #386, Salem OR')).toBe('386');
    expect(storeNumberIn('Flying J 0735')).toBe('735');
    expect(storeNumberIn('pilot travel center store 1234')).toBe('1234');
    expect(storeNumberIn('Love’s #386')).toBeNull();
    expect(storeNumberIn('Grand Island, NE')).toBeNull();
    expect(storeNumberIn(null)).toBeNull();
  });
});

describe('visitedStops', () => {
  const a = stop('10', [-98.5, 41]);
  const b = stop('20', [-98.497, 41], 'flyingj'); // ~250 m east of a
  const c = stop('30', [-90, 35]);
  it('matches a fill-up to the nearest stop within the radius, counts visits, keeps the newest', () => {
    const fills = [fill('3', 41.0004, -98.4995), fill('2', 41.0, -98.4972), fill('1', 41.0001, -98.5001), fill('0', 42, -98.5)];
    const v = visitedStops([a, b, c], fills, 500);
    expect(v.get(stopKey(a))).toMatchObject({ count: 2, last: { id: '3' } });
    expect(v.get(stopKey(b))).toMatchObject({ count: 1, last: { id: '2' } });
    expect(v.has(stopKey(c))).toBe(false);
  });
  it('falls back to a store number in the place text when there is no close GPS point', () => {
    const v = visitedStops([a, b, c], [fill('1', null, null, 'Pilot #30 Memphis'), fill('2', 35.2, -90.1, 'Flying J #30')], 500);
    expect(v.get(stopKey(c))?.count).toBe(2);
  });
});
