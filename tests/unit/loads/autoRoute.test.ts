import { describe, expect, it, vi } from 'vitest';
import type { Load } from '../../../src/loads/api';
import { autoLoadLiveRoute } from '../../../src/loads/autoRoute';
import { createStore, defaultState } from '../../../src/state/store';
import { makeWaypoint } from '../../../src/state/waypoints';

const mk = (id: string, pickup: string, delivery: string): Load => ({
  id, loadNo: id, broker: null, rate: 1, weight: null, equipment: null, commodity: null,
  pickup: { when: pickup, address: '80 COUNTY RD JERSEY CITY, NJ 07097', zip: null },
  delivery: { when: delivery, address: '2201 E COLLEGE AVE OAK CREEK, WI 53154', zip: null },
  miles: { deadhead: null, loaded: null, total: null },
});
const LIVE = mk('live', '12-08-2026 08:00', '12-10-2026 18:00');
const OLD = mk('old', '12-01-2026', '12-02-2026');
const NOW = Date.UTC(2026, 11, 9, 15, 0);
const wps = [makeWaypoint([0, 0], 'a'), makeWaypoint([1, 1], 'b')];

function setup(state: Partial<ReturnType<typeof defaultState>>, loads: Load[]) {
  const store = createStore({ ...defaultState(), ...state });
  const open = vi.fn(async () => true);
  const fetch = vi.fn(async () => loads);
  return { store, open, fetch, run: () => autoLoadLiveRoute({ store, loads: fetch, now: () => NOW, open }) };
}

describe('autoLoadLiveRoute', () => {
  it('opens the live load\'s route when the map has no route', async () => {
    const t = setup({}, [OLD, LIVE]);
    expect(await t.run()).toBe(LIVE);
    expect(t.open).toHaveBeenCalledWith(LIVE);
  });
  it('never replaces a route the user made, and does not even fetch', async () => {
    const t = setup({ waypoints: wps, routeSource: { kind: 'user' } }, [LIVE]);
    expect(await t.run()).toBeNull();
    expect(t.fetch).not.toHaveBeenCalled();
    expect(t.open).not.toHaveBeenCalled();
  });
  it('replaces another load\'s route with the live one, but not the live one\'s own', async () => {
    const other = setup({ waypoints: wps, routeSource: { kind: 'load', loadId: 'old' } }, [LIVE]);
    expect(await other.run()).toBe(LIVE);
    const same = setup({ waypoints: wps, routeSource: { kind: 'load', loadId: 'live' } }, [LIVE]);
    expect(await same.run()).toBeNull();
  });
  it('does nothing without a live load', async () => {
    const t = setup({}, [OLD]);
    expect(await t.run()).toBeNull();
    expect(t.open).not.toHaveBeenCalled();
  });
  it('gives up if the user made a route while the loads were loading', async () => {
    const t = setup({}, [LIVE]);
    t.fetch.mockImplementation(async () => { t.store.set({ waypoints: wps, routeSource: { kind: 'user' } }); return [LIVE]; });
    expect(await t.run()).toBeNull();
    expect(t.open).not.toHaveBeenCalled();
  });
  it('reports nothing when the route could not be opened', async () => {
    const t = setup({}, [LIVE]);
    t.open.mockResolvedValue(false);
    expect(await t.run()).toBeNull();
  });

  describe('at app start', () => {
    const start = (t: ReturnType<typeof setup>) => autoLoadLiveRoute({ store: t.store, loads: t.fetch, now: () => NOW, open: t.open, startup: true });
    it('replaces the restored last route with the live load\'s', async () => {
      const t = setup({ waypoints: wps, routeSource: { kind: 'user' } }, [LIVE]);
      expect(await start(t)).toBe(LIVE);
      expect(t.open).toHaveBeenCalledWith(LIVE);
    });
    it('still replaces it when only its labels changed meanwhile', async () => {
      const t = setup({ waypoints: wps, routeSource: { kind: 'user' } }, [LIVE]);
      t.fetch.mockImplementation(async () => { t.store.set({ waypoints: wps.map((w) => ({ ...w, label: 'x' })) }); return [LIVE]; });
      expect(await start(t)).toBe(LIVE);
    });
    it('gives up if the user changed the stops while the loads were loading', async () => {
      const t = setup({ waypoints: wps, routeSource: { kind: 'user' } }, [LIVE]);
      t.fetch.mockImplementation(async () => { t.store.set({ waypoints: [wps[0]!, makeWaypoint([2, 2], 'c')] }); return [LIVE]; });
      expect(await start(t)).toBeNull();
      expect(t.open).not.toHaveBeenCalled();
    });
    it('does nothing without a live load', async () => {
      const t = setup({ waypoints: wps, routeSource: { kind: 'user' } }, [OLD]);
      expect(await start(t)).toBeNull();
      expect(t.open).not.toHaveBeenCalled();
    });
  });
});
