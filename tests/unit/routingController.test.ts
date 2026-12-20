// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sameRoute, startRoutingController, type AvoidStatus } from '../../src/routing/controller';
import { createStore, defaultState } from '../../src/state/store';
import type { Route, Waypoint } from '../../src/types';

const route: Route = { coordinates: [[0, 0], [1, 1]], distance: 1000, duration: 60, provider: 'valhalla' };
vi.mock('../../src/routing/index', () => ({
  getRouter: () => ({ id: 'osrm', route: calls }),
}));
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const calls = vi.fn(async (..._args: unknown[]): Promise<Route[]> => [route]);
const wp = (id: string, lng: number): Waypoint => ({ id, lngLat: [lng, 40], label: id });
afterEach(() => {
  calls.mockClear();
  vi.useRealTimers();
});

describe('routing controller', () => {
  it('Route tap right after selecting both places sends one request, not two', async () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    const ctl = startRoutingController(store);
    store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
    ctl.reroute(); // user taps Route before the 400 ms debounce fires
    await vi.advanceTimersByTimeAsync(1000);
    ctl.reroute(); // and again once it is ready
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(store.get().routeStatus).toBe('ready');
  });

  it('a waypoint set before anything else is mounted is still routed (map-independent)', async () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    startRoutingController(store);
    store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.get().routes).toEqual([route]);
  });

  it('one change asks for the route at once; a burst asks once, after the last change', async () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    startRoutingController(store);
    store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveBeenCalledTimes(1); // no waiting for a single change
    await vi.advanceTimersByTimeAsync(5000);
    calls.mockClear();
    // a pin dragged: many changes close together
    for (let i = 1; i <= 5; i++) {
      store.set({ waypoints: [wp('a', -80), wp('b', -74 - i / 100)] });
      await vi.advanceTimersByTimeAsync(50);
    }
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.mock.calls.length).toBeLessThanOrEqual(2); // the first position and the last, none in between
    expect(store.get().routeStatus).toBe('ready');
  });

  it('stops set together with their route (adopt) are not routed again, and the route stays', async () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    const ctl = startRoutingController(store);
    store.set({ waypoints: [wp('a', -80), wp('b', -74)], routes: [route], routeStatus: 'ready' });
    ctl.adopt();
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).not.toHaveBeenCalled();
    expect(store.get().routes).toEqual([route]);
  });

  it('changing the destination re-routes', async () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    startRoutingController(store);
    store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
    await vi.advanceTimersByTimeAsync(1000);
    store.set({ waypoints: [wp('a', -80), wp('c', -75)] });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveBeenCalledTimes(2);
  });

  describe('toll-avoiding candidate', () => {
    const long = (km: number, min: number, tolled: boolean): Route => ({
      coordinates: [[-80, 40], [-74, 40.7]],
      distance: km * 1000,
      duration: min * 60,
      provider: 'valhalla',
      tollRuns: tolled ? [{ from: 0, to: 1, names: ['Turnpike'] }] : [],
    });
    const setup = (first: Route[], avoid: Route[] | Error) => {
      calls.mockImplementation(async (...args: unknown[]) => {
        const o = args[1] as { avoidTolls?: boolean };
        if (!o.avoidTolls) return first;
        if (avoid instanceof Error) throw avoid;
        return avoid;
      });
      const statuses: AvoidStatus[] = [];
      const store = createStore(defaultState());
      startRoutingController(store, { onAvoid: (st) => statuses.push(st) });
      return { store, statuses };
    };
    afterEach(() => calls.mockImplementation(async () => [route]));

    it('is added after the first routes for a long tolled trip, with one extra request', async () => {
      vi.useFakeTimers();
      const tolled = long(650, 420, true);
      const free = long(690, 450, false);
      const { store, statuses } = setup([tolled], [free]);
      store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.get().routes).toEqual([tolled, free]);
      expect(store.get().activeRouteIndex).toBe(0);
      expect(calls).toHaveBeenCalledTimes(2);
      expect(statuses.at(-1)).toBe('added');
    });

    it('is not requested for short or toll-free trips', async () => {
      vi.useFakeTimers();
      const a = setup([long(60, 50, true)], [long(70, 60, false)]);
      a.store.set({ waypoints: [wp('a', -80), wp('b', -79.5)] });
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveBeenCalledTimes(1);
      calls.mockClear();
      const b = setup([long(650, 420, false)], [long(690, 450, false)]);
      b.store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveBeenCalledTimes(1);
    });

    it('a duplicate of an existing route is not added', async () => {
      vi.useFakeTimers();
      const tolled = long(650, 420, true);
      const { store, statuses } = setup([tolled], [{ ...tolled, distance: 650_500 }]);
      store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.get().routes).toHaveLength(1);
      expect(statuses.at(-1)).toBe('same');
    });

    it('a failure keeps the standard route and only reports the comparison', async () => {
      vi.useFakeTimers();
      const tolled = long(650, 420, true);
      const { store, statuses } = setup([tolled], new Error('boom'));
      store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
      await vi.advanceTimersByTimeAsync(1000);
      expect(store.get().routes).toEqual([tolled]);
      expect(store.get().routeStatus).toBe('ready');
      expect(statuses.at(-1)).toBe('error');
    });

    it('a stale candidate (stops changed meanwhile) is dropped', async () => {
      vi.useFakeTimers();
      const tolled = long(650, 420, true);
      const pending: Array<(r: Route[]) => void> = [];
      calls.mockImplementation(async (...args: unknown[]) =>
        (args[1] as { avoidTolls?: boolean }).avoidTolls ? new Promise<Route[]>((r) => pending.push(r)) : [tolled],
      );
      const store = createStore(defaultState());
      startRoutingController(store);
      store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
      await vi.advanceTimersByTimeAsync(1000);
      store.set({ waypoints: [wp('a', -80), wp('c', -75)] });
      await vi.advanceTimersByTimeAsync(1000);
      expect(pending).toHaveLength(2);
      pending[0]!([long(690, 450, false)]); // the first trip's candidate arrives late
      await vi.advanceTimersByTimeAsync(10);
      expect(store.get().routes.every((r) => r.tollRuns?.length)).toBe(true);
    });

    it('sameRoute tolerates 0.3 % distance and 1 % time', () => {
      const r = long(1000, 600, true);
      expect(sameRoute(r, { ...r, distance: 1_002_900, duration: 605 * 60 })).toBe(true);
      expect(sameRoute(r, { ...r, distance: 1_004_000 })).toBe(false);
      expect(sameRoute(r, { ...r, duration: 610 * 60 })).toBe(false);
    });
  });
});
