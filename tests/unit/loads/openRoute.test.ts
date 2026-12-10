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
const hit = (lng: number, lat: number): Place => ({ label: 'x', lngLat: [lng, lat], kind: 'address' });

describe('stopQueries', () => {
  it('tries the address, then the ZIP', () => {
    expect(stopQueries(load.pickup)).toEqual(['80 COUNTY RD JERSEY CITY, NJ 07097', '07097']);
    expect(stopQueries(load.delivery)).toEqual(['2201 E COLLEGE AVE OAK CREEK, WI 53154', '53154']);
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
    const { store, deps } = setup(async (q) => [q.startsWith('80') ? hit(-74.1, 40.7) : hit(-87.9, 43.0)]);
    expect(await openLoadRoute(load, deps)).toBe(true);
    const s = store.get();
    expect(s.waypoints.map((w) => w.lngLat)).toEqual([[-74.1, 40.7], [-87.9, 43.0]]);
    expect(s.waypoints.map((w) => w.label)).toEqual(['Jersey City, NJ', 'Oak Creek, WI']);
    expect(s.routeSource).toEqual({ kind: 'load', loadId: 'L1' });
    expect(deps.showMap).toHaveBeenCalledOnce();
  });
  it('falls back to the ZIP when the address is not found', async () => {
    const { store, deps } = setup(async (q) => (/^\d{5}$/.test(q) ? [hit(-74, 40)] : q.startsWith('2201') ? [hit(-87, 43)] : []));
    expect(await openLoadRoute(load, deps)).toBe(true);
    expect(store.get().waypoints[0]!.lngLat).toEqual([-74, 40]);
  });
  it('leaves the map\'s route alone and says why when a stop cannot be found or has no address', async () => {
    const a = setup(async () => []);
    expect(await openLoadRoute(load, a.deps)).toBe(false);
    expect(a.deps.toast).toHaveBeenCalledOnce();
    expect(a.store.get().routeSource).toEqual({ kind: 'user' });
    expect(a.deps.showMap).not.toHaveBeenCalled();
    const b = setup(async () => [hit(1, 1)]);
    expect(await openLoadRoute({ ...load, pickup: null }, b.deps)).toBe(false);
    expect(b.deps.toast).toHaveBeenCalledOnce();
  });
});
