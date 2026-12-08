import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRouter } from '../../src/routing';
import { buildOrsBody, orsProvider, parseOrs } from '../../src/routing/ors';
import { buildOsrmUrl, osrmProvider, parseOsrm } from '../../src/routing/osrm';
import { RoutingError } from '../../src/routing/types';
import { formatDuration } from '../../src/util/units';

const fx = (n: string) => JSON.parse(readFileSync(`tests/fixtures/${n}`, 'utf8'));
const resp = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
afterEach(() => vi.unstubAllGlobals());

describe('osrm', () => {
  it('builds URLs with lng,lat and 6 decimals; alternatives only for 2 waypoints', () => {
    const u = buildOsrmUrl(
      [
        [-74.1724, 40.7357],
        [-87.9, 43],
      ],
      true,
      'http://osrm',
    );
    expect(u).toBe(
      'http://osrm/route/v1/driving/-74.172400,40.735700;-87.900000,43.000000?overview=full&geometries=geojson&alternatives=true&steps=false',
    );
    const three = buildOsrmUrl(
      [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
      true,
    );
    expect(three).toContain('alternatives=false');
  });
  it('parses routes with alternatives', () => {
    const routes = parseOsrm(fx('osrm-route-2alts.json'));
    expect(routes).toHaveLength(2);
    expect(routes[0]).toMatchObject({
      distance: 1400000,
      duration: 50400,
      provider: 'osrm',
      summary: 'I-80 W, I-90 W',
    });
    expect(routes[0]?.coordinates).toHaveLength(10);
  });
  it('maps NoRoute to a RoutingError', () => {
    expect(() => parseOsrm(fx('osrm-error.json'))).toThrowError(RoutingError);
    try {
      parseOsrm(fx('osrm-error.json'));
    } catch (e) {
      expect((e as RoutingError).code).toBe('NoRoute');
      expect((e as RoutingError).userMessage).toMatch(/No driving route/);
    }
  });
  it('maps HTTP 429 to a friendly message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => resp({}, 429)),
    );
    await expect(
      osrmProvider.route(
        [
          [0, 0],
          [1, 1],
        ],
        { alternatives: false },
      ),
    ).rejects.toMatchObject({
      code: 'RATE_LIMIT',
      userMessage: 'Routing server busy, try again in a few seconds',
    });
  }, 10_000);
});

describe('ors', () => {
  it('builds the body', () => {
    const b = buildOrsBody(
      [
        [0, 0],
        [1, 1],
      ],
      true,
    );
    expect(b.coordinates).toEqual([
      [0, 0],
      [1, 1],
    ]);
    expect(b.alternative_routes).toBeDefined();
    expect(
      buildOrsBody(
        [
          [0, 0],
          [1, 1],
          [2, 2],
        ],
        true,
      ).alternative_routes,
    ).toBeUndefined();
  });
  it('parses the fixture', () => {
    const r = parseOrs(fx('ors-hgv.json'));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ distance: 1410000.5, duration: 53000.2, provider: 'ors-hgv' });
  });
  it('retries without alternatives on 400', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(resp({}, 400))
      .mockResolvedValueOnce(resp(fx('ors-hgv.json')));
    vi.stubGlobal('fetch', f);
    const r = await orsProvider('key').route(
      [
        [0, 0],
        [1, 1],
      ],
      { alternatives: true },
    );
    expect(r).toHaveLength(1);
    expect(f).toHaveBeenCalledTimes(2);
    expect(
      JSON.parse(String((f.mock.calls[1] as [string, RequestInit])[1].body)).alternative_routes,
    ).toBeUndefined();
    expect((f.mock.calls[0] as [string, RequestInit])[1].headers).toMatchObject({ Authorization: 'key' });
  });
  it('maps 401 to an invalid key error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => resp({}, 401)),
    );
    await expect(
      orsProvider('bad').route(
        [
          [0, 0],
          [1, 1],
        ],
        { alternatives: false },
      ),
    ).rejects.toMatchObject({
      code: 'BAD_KEY',
      userMessage: 'Invalid OpenRouteService key',
    });
  });
});

describe('getRouter', () => {
  it('requires a key for ors-hgv', () => {
    expect(() => getRouter({ routingProvider: 'ors-hgv', orsApiKey: null })).toThrowError(/Settings/);
    expect(getRouter({ routingProvider: 'ors-hgv', orsApiKey: 'k' }).id).toBe('ors-hgv');
    expect(getRouter({ routingProvider: 'valhalla', orsApiKey: null }).id).toBe('valhalla');
  });
});

describe('formatDuration', () => {
  it('formats', () => {
    expect(formatDuration(50400)).toBe('14 h 00 m');
    expect(formatDuration(50700)).toBe('14 h 05 m');
    expect(formatDuration(600)).toBe('10 m');
  });
});

it('routes all stops with the loaded dry van dimensions and gross weight without a key', async () => {
  const fetch = vi.fn().mockResolvedValue(resp(fx('osrm-route-2alts.json')));
  vi.stubGlobal('fetch', fetch);
  const router = getRouter({ routingProvider: 'valhalla', orsApiKey: null });
  const routes = await router.route([[-88, 42], [-86, 41], [-84, 40]], { alternatives: false });
  const request = JSON.parse(new URL(fetch.mock.calls[0]![0]).searchParams.get('json')!);
  expect(request.locations).toEqual([{ lon: -88, lat: 42 }, { lon: -86, lat: 41 }, { lon: -84, lat: 40 }]);
  expect(request.costing).toBe('truck');
  const truck = request.costing_options.truck;
  expect(truck.height).toBeCloseTo(4.1148, 5);
  expect(truck.width).toBeCloseTo(2.5908, 5);
  expect(truck.length).toBeCloseTo(19.812, 5);
  expect(truck.weight).toBeCloseTo(36.28739, 5);
  expect(routes[0]?.provider).toBe('valhalla');
});
