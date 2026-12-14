// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createTariffLoader } from '../../src/tolls/load';
import { createTollStore, defaultTollSettings, loadTollSettings } from '../../src/tolls/state';
import type { TariffIndex, TariffRegion } from '../../src/tolls/types';

describe('toll settings', () => {
  it('defaults: 5 axles, E-ZPass, $4.00 diesel, 7.5 MPG, depart now', () => {
    expect(defaultTollSettings()).toEqual({ axles: 5, payment: 'ezpass', agency: 'other', transponder: 'e-zpass', departure: null, dieselPrice: 4, mpg: 7.5 });
  });
  it('validates each saved field and never restores a planned departure', () => {
    const s = loadTollSettings(JSON.stringify({ axles: 6, payment: 'cash', agency: 'NJ', transponder: 'sunpass', departure: 123, dieselPrice: 3.5, mpg: 6.2 }));
    expect(s).toEqual({ axles: 6, payment: 'cash', agency: 'NJ', transponder: 'sunpass', departure: null, dieselPrice: 3.5, mpg: 6.2 });
    const bad = loadTollSettings(JSON.stringify({ axles: 40, payment: 'gold', agency: '<x>', transponder: 'gold-pass', dieselPrice: -1, mpg: 'x' }));
    expect(bad).toEqual(defaultTollSettings());
    expect(loadTollSettings('{not json')).toEqual(defaultTollSettings());
  });
  it('store persists settings without the departure', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const store = createTollStore(storage);
    store.set({ settings: { ...store.get().settings, mpg: 6, departure: 1 } });
    expect(JSON.parse(mem.get('ep:tolls:v1')!)).toMatchObject({ mpg: 6, departure: null });
    expect(createTollStore(storage).get().settings.mpg).toBe(6);
  });
});

describe('tariff loader', () => {
  const index: TariffIndex = {
    schema: 1,
    generated: '2026-12-08',
    coverage: { verified: 1, total: 2 },
    regions: [
      { id: 'east', file: 'east.json', bbox: [-85, 38, -73, 43], states: ['PA'] },
      { id: 'west', file: 'west.json', bbox: [-125, 32, -114, 42], states: ['CA'] },
    ],
  };
  const region = (id: string): TariffRegion => ({ schema: 1, region: id, generated: '', bbox: [0, 0, 0, 0], facilities: [] });

  it('loads only the regions a route needs, once', async () => {
    const get = vi.fn(async (url: string) => (url.endsWith('index.json') ? index : region(url)) as never);
    const loader = createTariffLoader(get, './tolls/index.json');
    expect((await loader.forBbox([-80, 40, -74, 41])).covered).toBe(true);
    await loader.forBbox([-79, 40, -75, 41]);
    expect(get.mock.calls.map((c) => c[0].split('/').pop())).toEqual(['index.json', 'east.json']);
    // a trip outside every region loads nothing and is not "covered"
    expect((await loader.forBbox([-100, 30, -99, 31])).covered).toBe(false);
    // partly outside the region: its facilities load, but the area is not fully covered
    expect((await loader.forBbox([-90, 40, -74, 41])).covered).toBe(false);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('retries after a failed download', async () => {
    let fail = true;
    const get = vi.fn(async (url: string) => {
      if (fail) throw new Error('offline');
      return (url.endsWith('index.json') ? index : region(url)) as never;
    });
    const loader = createTariffLoader(get, './tolls/index.json');
    await expect(loader.forBbox([-80, 40, -74, 41])).rejects.toThrow('offline');
    fail = false;
    await expect(loader.forBbox([-80, 40, -74, 41])).resolves.toMatchObject({ covered: true });
  });
});

describe('withinExtent', () => {
  it('a trip across two regions is judged against their joint extent', async () => {
    const { withinExtent } = await import('../../src/tolls/load');
    const west: [number, number, number, number] = [-85, 40.8, -80.5, 41.7];
    const east: [number, number, number, number] = [-80.6, 39.6, -74, 41.5];
    expect(withinExtent([west, east], [-84, 40, -75, 41])).toBe(true);
    expect(withinExtent([west], [-84, 40, -75, 41])).toBe(false);
    expect(withinExtent([west, east], [-84, 40, -75, 41.8])).toBe(false);
    expect(withinExtent([], [-84, 40, -83, 41])).toBe(false);
  });
});
