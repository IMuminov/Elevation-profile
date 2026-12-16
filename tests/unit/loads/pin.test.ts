// The bot's exact pins of a load's addresses (made-up addresses and points).
import { describe, expect, it, vi } from 'vitest';
import type { Load, Stop } from '../../../src/loads/api';
import { createFuelJob, type FuelJobDeps } from '../../../src/loads/fuelJob';
import { buildFuelRecord, parseFuelRecord } from '../../../src/loads/fuelRecord';
import { LocalFuelStore } from '../../../src/loads/fuelStore';
import { locate } from '../../../src/loads/openRoute';
import { exactPinOf, pinKey, pinOf, pinsHash } from '../../../src/loads/pin';
import { buildLoadPlaces } from '../../../src/trip/loadPlaces';
import type { Profile, Route } from '../../../src/types';

const stop = (address: string, zip: string, state: string, city: string, street: string): Stop =>
  ({ when: '12-10-2026 08:00', address, zip, street, city, state });
const withPin = (s: Stop, lng: number, lat: number, precision = 'house'): Stop =>
  ({ ...s, pin: { lng, lat, precision, source: 'openstreetmap', for: pinKey(s), at: '2026-12-16T00:00:00Z' } });
const PU = stop('TEST SHIPPER 100 TEST RD TESTVILLE, NJ 07097', '07097', 'NJ', 'Testville', '100 TEST RD');
const DEL = stop('TEST RECEIVER 200 SAMPLE AVE SAMPLETON, WI 53154', '53154', 'WI', 'Sampleton', '200 SAMPLE AVE');
const load = (pickup: Stop, delivery: Stop): Load => ({
  id: 'T1', loadNo: 'T1', broker: null, rate: 1000, weight: null, equipment: null, commodity: null, addedAt: '2026-12-10T00:00:00Z',
  pickup, delivery, miles: { deadhead: 0, loaded: 800, total: 800 },
});

describe('pinOf', () => {
  it('reads a pin made for the current address', () => {
    expect(pinOf(withPin(PU, -74.1, 40.7))).toEqual({ at: [-74.1, 40.7], precision: 'house' });
    expect(exactPinOf(withPin(PU, -74.1, 40.7, 'street'))?.precision).toBe('street');
  });
  it('ignores a pin for an older address, a city-only pin as "exact", and anything malformed', () => {
    expect(pinOf({ ...withPin(PU, -74.1, 40.7), address: 'TEST SHIPPER 102 TEST RD TESTVILLE, NJ 07097' })).toBeNull();
    expect(pinOf(withPin(PU, -74.1, 40.7, 'city'))?.precision).toBe('city');
    expect(exactPinOf(withPin(PU, -74.1, 40.7, 'city'))).toBeNull();
    expect(pinOf({ ...PU, pin: { lng: 'x', lat: 1, precision: 'house', for: pinKey(PU) } })).toBeNull();
    expect(pinOf({ ...PU, pin: { lng: 10, lat: 50, precision: 'house', for: pinKey(PU) } })).toBeNull(); // not in the US
    expect(pinOf({ ...PU, pin: { lng: -74, lat: 40, precision: 'roof', for: pinKey(PU) } })).toBeNull();
    expect(pinOf(PU)).toBeNull();
  });
  it('writes the address key the way the bot does', () => {
    expect(pinKey({ address: 'Test  Dc, 1200 E. 40th Ave', zip: '80205' })).toBe('TEST DC 1200 E 40TH AVE|80205');
  });
  it('pinsHash only with both exact pins', () => {
    expect(pinsHash(load(withPin(PU, -74.1, 40.7), DEL))).toBeNull();
    expect(pinsHash(load(withPin(PU, -74.1, 40.7), withPin(DEL, -87.9, 42.9)))).toBe('-74.1,40.7>-87.9,42.9');
  });
});

describe('the pin is used instead of a lookup', () => {
  it('Show route on map', async () => {
    const search = vi.fn(async () => []);
    const r = await locate(withPin(PU, -74.1, 40.7), search);
    expect(r).toEqual({ at: [-74.1, 40.7], label: 'Testville, NJ', found: 'address' });
    expect(search).not.toHaveBeenCalled();
    expect(await locate(withPin(PU, -74.1, 40.7, 'zip'), search)).toBeNull(); // a ZIP-only pin: looked up as before
    expect(search).toHaveBeenCalled();
  });
  it('Trip Logger matching', async () => {
    const search = vi.fn(async () => []);
    const { places } = await buildLoadPlaces([load(withPin(PU, -74.1, 40.7), withPin(DEL, -87.9, 42.9))], search);
    expect(places[0]!.pickup).toMatchObject({ at: [-74.1, 40.7], precision: 'street' });
    expect(places[0]!.delivery.at).toEqual([-87.9, 42.9]);
    expect(search).not.toHaveBeenCalled();
  });
});

describe('fuel estimate', () => {
  const ROUTE = { distance: 1_287_475, coordinates: [[0, 0], [1, 1]] } as unknown as Route;
  const PROFILE = { stats: { ascent: 900, descent: 800, maxElev: 600 } } as unknown as Profile;
  const flush = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); };
  function setup() {
    const store = new LocalFuelStore(null);
    const calls = { search: [] as [string, string | null | undefined][], route: [] as unknown[] };
    const deps: FuelJobDeps = {
      store, settings: { get: () => ({ cruiseMph: 65 }) },
      search: async (q, state) => { calls.search.push([q, state]); return [-80, 41]; },
      route: async (from, to) => { calls.route.push([from, to]); return ROUTE; },
      profile: async () => PROFILE,
      simulate: async () => ({ speedMph: 65, fuelGal: 120, distanceM: 1_287_475, reducedFidelity: false, terrainUsableFraction: 1 }),
      now: () => 1_000_000, setTimer: () => 1, clearTimer: () => undefined, isVisible: () => true, onVisibility: () => () => undefined,
      retries: 1, backoffMs: [1000], gapMs: 0,
    };
    return { job: createFuelJob(deps), store, calls };
  }

  it('a lookup stays in the stop\'s state', async () => {
    const t = setup();
    t.job.setLoads([load(PU, DEL)]);
    await flush();
    expect(t.calls.search[0]).toEqual(['100 TEST RD, Testville, NJ 07097', 'NJ']);
    expect(t.store.get('T1')?.pinsHash).toBeUndefined();
  });

  it('is redone once when the pins arrive, then routed between the pins', async () => {
    const t = setup();
    t.job.setLoads([load(PU, DEL)]);
    await flush();
    expect(t.calls.route).toHaveLength(1);
    const pinned = load(withPin(PU, -74.1, 40.7), withPin(DEL, -87.9, 42.9));
    t.job.setLoads([pinned]);
    await flush();
    expect(t.calls.route).toHaveLength(2);
    expect(t.calls.route[1]).toEqual([[-74.1, 40.7], [-87.9, 42.9]]);
    expect(t.store.get('T1')?.pinsHash).toBe(pinsHash(pinned));
    t.job.setLoads([pinned]);
    await flush();
    expect(t.calls.route).toHaveLength(2); // once only
    expect(t.job.state('T1')).toBe('done');
  });

  it('pinsHash survives saving and reading back', () => {
    const r = buildFuelRecord({ load: load(withPin(PU, -74.1, 40.7), withPin(DEL, -87.9, 42.9)), weightLb: 70_000, cruiseMph: 65, zipOnly: false, nowIso: '2026-12-16T00:00:00Z',
      sim: { speedMph: 65, fuelGal: 120, distanceM: 1_287_475, reducedFidelity: false, terrainUsableFraction: 1 } });
    expect(parseFuelRecord(JSON.parse(JSON.stringify(r)))?.pinsHash).toBe('-74.1,40.7>-87.9,42.9');
  });
});
