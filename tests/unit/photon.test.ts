import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatPhotonLabel,
  parseCoordinateQuery,
  parsePhotonResponse,
  reverseGeocode,
  searchPlaces,
} from '../../src/geocode/photon';

const fx = (n: string) => JSON.parse(readFileSync(`tests/fixtures/${n}`, 'utf8'));
afterEach(() => vi.unstubAllGlobals());

describe('photon', () => {
  it('filters to US and formats labels', () => {
    const places = parsePhotonResponse(fx('photon-newark.json'));
    expect(places.map((p) => p.label)).toEqual(['Newark, New Jersey', 'Newark, Delaware']);
    expect(places[0]?.lngLat).toEqual([-74.1723667, 40.735657]);
  });
  it('dedupes identical labels', () => {
    const f = fx('photon-newark.json');
    f.features.push(f.features[0]);
    expect(parsePhotonResponse(f)).toHaveLength(2);
  });
  it('formats street addresses with fallbacks', () => {
    expect(
      formatPhotonLabel({ housenumber: '12', street: 'Broad Street', city: 'Newark', state: 'New Jersey' }),
    ).toBe('12 Broad Street, Newark, New Jersey');
    expect(formatPhotonLabel({ name: 'Denver', city: 'Denver', state: 'Colorado' })).toBe('Denver, Colorado');
    expect(formatPhotonLabel({ postcode: '07102' })).toBe('07102');
  });
  it('parses coordinate queries (lat, lng)', () => {
    expect(parseCoordinateQuery('40.7357, -74.1724')).toEqual([-74.1724, 40.7357]);
    expect(parseCoordinateQuery('40.7357 -74.1724')).toEqual([-74.1724, 40.7357]);
    expect(parseCoordinateQuery('91, 10')).toBeNull();
    expect(parseCoordinateQuery('10, 181')).toBeNull();
    expect(parseCoordinateQuery('Newark')).toBeNull();
  });
  it('searchPlaces builds the request and parses', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify(fx('photon-newark.json'))));
    vi.stubGlobal('fetch', f);
    const out = await searchPlaces('Newark', { near: [-100, 40] });
    expect(out).toHaveLength(2);
    const url = String((f.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('q=Newark');
    expect(url).toContain('lat=40');
    expect(url).toContain('lon=-100');
    expect(url).toContain('bbox=');
  });
  it('reverseGeocode falls back to coordinates on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    expect(await reverseGeocode([-74.006, 40.7128])).toBe('40.7128, -74.0060');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(fx('photon-reverse.json')))),
    );
    expect(await reverseGeocode([-74.1724, 40.7357])).toBe('12 Broad Street, Newark, New Jersey');
  });
});
