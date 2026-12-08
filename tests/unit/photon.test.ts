import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatPhotonLabel,
  parseCoordinateQuery,
  parseNominatimResponse,
  parsePhotonResponse,
  parseZipQuery,
  parseZipResponse,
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

describe('zip / fallback search', () => {
  it('detects ZIP and ZIP+4 only', () => {
    expect(parseZipQuery(' 90210 ')).toBe('90210');
    expect(parseZipQuery('90210-1234')).toBe('90210');
    expect(parseZipQuery('9021')).toBeNull();
    expect(parseZipQuery('Denver')).toBeNull();
  });
  it('parses zip lookup into [lng, lat]', () => {
    const r = parseZipResponse('90210', {
      places: [
        {
          'place name': 'Beverly Hills',
          longitude: '-118.4065',
          latitude: '34.0901',
          'state abbreviation': 'CA',
        },
      ],
    });
    expect(r).toEqual([
      { label: '90210 · Beverly Hills, CA', lngLat: [-118.4065, 34.0901], kind: 'postcode' },
    ]);
  });
  it('parses nominatim results', () => {
    const r = parseNominatimResponse([
      { lat: '39.7', lon: '-104.9', display_name: 'Denver, Colorado, United States' },
    ]);
    expect(r[0]?.lngLat).toEqual([-104.9, 39.7]);
    expect(r[0]?.label).toBe('Denver, Colorado');
  });
  it('searchPlaces uses the zip lookup for ZIP queries', async () => {
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(
          url.includes('/us/')
            ? JSON.stringify({
                places: [
                  { 'place name': 'X', longitude: '-100', latitude: '40', 'state abbreviation': 'NE' },
                ],
              })
            : '{}',
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const r = await searchPlaces('68601');
    expect(r[0]?.lngLat).toEqual([-100, 40]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/us/68601');
  });
});
