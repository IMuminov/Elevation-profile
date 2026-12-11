import { describe, expect, it, vi } from 'vitest';
import type { Place } from '../../../src/geocode/photon';
import type { Load } from '../../../src/loads/api';
import { openLoadRoute, stopQueries } from '../../../src/loads/openRoute';
import { createStore, defaultState } from '../../../src/state/store';

const load: Load = {
  id: 'L1', loadNo: 'L1', broker: null, rate: 1000, weight: null, equipment: null, commodity: null,
  pickup: { when: null, address: '80 COUNTY RD JERSEY CITY, NJ 07097', zip: '07097' },
  delivery: { when: null, address: '2201 E COLLEGE AVE OAK CREEK, WI 53154', zip: null },
  miles: { deadhead: null, loaded: null, total: null },
};
const hit = (lng: number, lat: number, label = 'x, Somewhere, New Jersey'): Place => ({ label, lngLat: [lng, lat], kind: 'address' });

describe('stopQueries', () => {
  it('tries the address, then the ZIP', () => {
    expect(stopQueries(load.pickup)).toEqual(['80 COUNTY RD JERSEY CITY, NJ 07097', 'Jersey City, NJ', '07097']);
    expect(stopQueries(load.delivery)).toEqual(['2201 E COLLEGE AVE OAK CREEK, WI 53154', 'Oak Creek, WI', '53154']);
    const read = { when: null, address: '1200 W 5TH ST SALT LAKE CITY, UT 84104', street: '1200 W 5TH ST', city: 'Salt Lake City', state: 'UT', zip: '84104' };
    expect(stopQueries(read)).toEqual(['1200 W 5TH ST, Salt Lake City, UT 84104', 'Salt Lake City, UT', '84104']);
    expect(stopQueries(null)).toEqual([]);
  });
});

describe('openLoadRoute', () => {
  const setup = (search: (q: string) => Promise<Place[]>) => {
    const store = createStore(defaultState());
    const deps = { store, search, showMap: vi.fn(), toast: vi.fn() };
    return { store, deps };
  };
  it('sets the waypoints from the two stops, marks the route as the load\'s and shows the map', async () => {
    const { store, deps } = setup(async (q) => [q.startsWith('80') ? hit(-74.1, 40.7) : hit(-87.9, 43.0, 'x, Oak Creek, Wisconsin')]);
    expect(await openLoadRoute(load, deps)).toBe(true);
    const s = store.get();
    expect(s.waypoints.map((w) => w.lngLat)).toEqual([[-74.1, 40.7], [-87.9, 43.0]]);
    expect(s.waypoints.map((w) => w.label)).toEqual(['Jersey City, NJ', 'Oak Creek, WI']);
    expect(s.routeSource).toEqual({ kind: 'load', loadId: 'L1' });
    expect(deps.showMap).toHaveBeenCalledOnce();
  });
  it('falls back to the ZIP when the address is not found', async () => {
    const { store, deps } = setup(async (q) => (/^\d{5}$/.test(q) ? [hit(-74, 40)] : q.startsWith('2201') ? [hit(-87, 43, 'x, Wisconsin')] : []));
    expect(await openLoadRoute(load, deps)).toBe(true);
    expect(store.get().waypoints[0]!.lngLat).toEqual([-74, 40]);
  });
  it('leaves the map\'s route alone and says why when a stop cannot be found or has no address', async () => {
    const a = setup(async () => []);
    expect(await openLoadRoute(load, a.deps)).toBe(false);
    expect(a.deps.toast).toHaveBeenCalledOnce();
    expect(a.store.get().routeSource).toEqual({ kind: 'user' });
    expect(a.deps.showMap).not.toHaveBeenCalled();
    const b = setup(async () => [hit(1, 1, 'x, New Jersey')]);
    expect(await openLoadRoute({ ...load, pickup: null }, b.deps)).toBe(false);
    expect(b.deps.toast).toHaveBeenCalledOnce();
  });
  it('never takes a hit from another state: same street number in Maryland is skipped (Colorado to Utah load)', async () => {
    const cu: Load = {
      ...load,
      pickup: { when: null, address: '1200 W 5TH ST AURORA CO 80011', street: '1200 W 5TH ST', city: 'Aurora', state: 'CO', zip: '80011' },
      delivery: { when: null, address: '1200 W 5TH ST SALT LAKE CITY UT 84104', street: '1200 W 5TH ST', city: 'Salt Lake City', state: 'UT', zip: '84104' },
    };
    const search = async (q: string): Promise<Place[]> => {
      if (q.startsWith('1200 W 5TH ST, Salt')) return [hit(-76.6, 39.3, '1200 West 5th Street, Baltimore, Maryland')];
      if (q.startsWith('1200 W 5TH ST, Aurora')) return [hit(-104.8, 39.7, '1200 W 5th St, Aurora, Colorado')];
      return q === '84104' ? [hit(-111.95, 40.76, '84104 · Salt Lake City, UT')] : [];
    };
    const { store, deps } = setup(search);
    expect(await openLoadRoute(cu, deps)).toBe(true);
    expect(store.get().waypoints.map((w) => w.lngLat)).toEqual([[-104.8, 39.7], [-111.95, 40.76]]);
    expect(store.get().waypoints.map((w) => w.label)).toEqual(['Aurora, CO', 'Salt Lake City, UT']);
    const wrongOnly = setup(async () => [hit(-76.6, 39.3, '1200 West 5th Street, Baltimore, Maryland')]);
    expect(await openLoadRoute(cu, wrongOnly.deps)).toBe(false);
  });
});
