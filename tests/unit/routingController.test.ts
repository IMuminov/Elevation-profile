// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sameRoute, startRoutingController, type AvoidStatus, type MoreStatus } from '../../src/routing/controller';
import { createStore, defaultState } from '../../src/state/store';
import type { Route, Waypoint } from '../../src/types';
import { RoutingError } from '../../src/routing/types';
import { osrmProvider } from '../../src/routing/osrm';

const route: Route = { coordinates: [[0, 0], [1, 1]], distance: 1000, duration: 60, provider: 'valhalla' };
vi.mock('../../src/routing/index', () => ({
  getRouter: () => ({ id: routerId, route: calls }),
}));
vi.mock('../../src/routing/osrm', () => ({ osrmProvider: { id: 'osrm', route: vi.fn() } }));
let routerId: 'osrm' | 'valhalla' = 'osrm';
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

describe('other ways to go (a long trip the truck router gives one route for)', () => {
  // made-up trip from 110° W to 90° W along 40° N, about 1,700 km: the router's own route goes straight across
  const straight = (via: number | null, distance: number, duration: number): Route => ({
    // a point every 0.1° of longitude, as a real route has many
    coordinates: Array.from({ length: 201 }, (_, i): [number, number] => {
      const lng = -110 + i / 10;
      return [lng, via === null ? 40 : 40 + (via - 40) * (1 - Math.abs(lng + 100) / 10)];
    }),
    distance, duration, provider: 'valhalla', candidate: 'standard',
  });
  const opts = (a: unknown): { corridorVia?: [number, number]; avoidTolls?: boolean } => a as { corridorVia?: [number, number] };
  afterEach(() => {
    routerId = 'osrm';
    calls.mockImplementation(async () => [route]);
  });

  it('routes through hub cities away from the first route until there are three, then stops', async () => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    calls.mockImplementation(async (...args: unknown[]) => {
      const via = opts(args[1]).corridorVia;
      // each way through a hub comes back as a road through the hub's latitude
      return [via ? straight(via[1], 1_800_000 + Math.abs(via[1] - 40) * 100_000 + Math.abs(via[0] + 100) * 50_000, 70_000 + Math.abs(via[1] - 40) * 3000 + Math.abs(via[0] + 100) * 1500) : straight(null, 1_750_000, 68_000)];
    });
    const more: MoreStatus[] = [];
    const store = createStore(defaultState());
    startRoutingController(store, { onMore: (m) => more.push(m) });
    store.set({ waypoints: [wp('a', -110), wp('b', -90)] });
    await vi.advanceTimersByTimeAsync(20_000);
    const routes = store.get().routes;
    expect(routes).toHaveLength(3);
    const vias = calls.mock.calls.map((c) => opts(c[1]).corridorVia).filter(Boolean);
    expect(vias).toHaveLength(2); // two hubs were enough: no more requests once there are three routes
    // the two hubs are on different sides or far apart: each away from the routes found before it
    expect(Math.abs(vias[0]![1] - 40)).toBeGreaterThan(1);
    expect(more).toEqual(['idle', 'loading', 'added']);
    expect(store.get().activeRouteIndex).toBe(0); // the first route stays selected
  });

  it('a way much slower than the fastest is not offered; a failed hub is skipped; "none" when nothing came', async () => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    let n = 0;
    calls.mockImplementation(async (...args: unknown[]) => {
      if (!opts(args[1]).corridorVia) return [straight(null, 1_750_000, 68_000)];
      n++;
      if (n === 1) throw new Error('router busy');
      return [straight(43, 2_600_000, 68_000 * 1.5)];
    });
    const more: MoreStatus[] = [];
    const store = createStore(defaultState());
    startRoutingController(store, { onMore: (m) => more.push(m) });
    store.set({ waypoints: [wp('a', -110), wp('b', -90)] });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(store.get().routes).toHaveLength(1);
    expect(n).toBeGreaterThan(1);
    expect(more.at(-1)).toBe('none');
  });

  it('a trip the router already gave two routes for asks for no more', async () => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    calls.mockImplementation(async () => [straight(null, 1_750_000, 68_000), straight(41, 1_800_000, 70_000)]);
    const store = createStore(defaultState());
    startRoutingController(store);
    store.set({ waypoints: [wp('a', -110), wp('b', -90)] });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.get().routes).toHaveLength(2);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it('short trips and other routers keep the router\'s own routes', async () => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    const store = createStore(defaultState());
    startRoutingController(store);
    store.set({ waypoints: [wp('a', -100), wp('b', -99)] }); // about 85 km
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.mock.calls.some((c) => opts(c[1]).corridorVia)).toBe(false);
    routerId = 'osrm';
    store.set({ waypoints: [wp('a', -110), wp('b', -90)] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls.mock.calls.some((c) => opts(c[1]).corridorVia)).toBe(false);
  });
});

describe('truck router down', () => {
  const carRoute: Route = { ...route, provider: 'osrm' };
  const run = async (err: unknown) => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    calls.mockRejectedValueOnce(err);
    const store = createStore(defaultState());
    startRoutingController(store);
    store.set({ waypoints: [wp('a', -80), wp('b', -74)] });
    await vi.advanceTimersByTimeAsync(3000);
    return store;
  };
  it.each(['TIMEOUT', 'NETWORK', 'TRUCK_ROUTE'])('%s falls back to a car route and says so', async (code) => {
    vi.mocked(osrmProvider.route).mockResolvedValueOnce([carRoute]);
    const store = await run(new RoutingError(code, 'x'));
    expect(store.get().routeStatus).toBe('ready');
    expect(store.get().routes[0]?.provider).toBe('osrm');
    expect(document.body.textContent).toContain('Truck router unavailable');
  });
  it('a real "no route" answer is not replaced by a car route', async () => {
    vi.mocked(osrmProvider.route).mockClear();
    const store = await run(new RoutingError('DISTANCE', 'too long'));
    expect(store.get().routeStatus).toBe('error');
    expect(osrmProvider.route).not.toHaveBeenCalled();
  });
});

describe('long trips and OpenRouteService', () => {
  const far = (id: string, lng: number, lat: number): Waypoint => ({ id, lngLat: [lng, lat], label: id });
  const longTrip = [far('a', -74.17, 40.73), far('b', -118.24, 34.05)];

  it('without a key a long trip goes to the usual router', async () => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    const store = createStore({ ...defaultState(), orsApiKey: null });
    startRoutingController(store);
    store.set({ waypoints: longTrip });
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls).toHaveBeenCalled(); // (other ways to go may follow the first request)
    expect(fetchMock).not.toHaveBeenCalled(); // OpenRouteService was not asked
    expect(store.get().routeStatus).toBe('ready');
    vi.unstubAllGlobals();
    routerId = 'osrm';
  });

  it('with a key a long trip is asked of OpenRouteService in one request, and if that fails the usual router takes over', async () => {
    vi.useFakeTimers();
    routerId = 'valhalla';
    const fetchMock = vi.fn(async () => new Response('{}', { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const store = createStore({ ...defaultState(), orsApiKey: 'k' });
    startRoutingController(store);
    store.set({ waypoints: longTrip });
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchMock).toHaveBeenCalled(); // (the http helper retries once)
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('driving-hgv');
    expect(calls).toHaveBeenCalled(); // the fall back (other ways to go may follow)
    expect(store.get().routeStatus).toBe('ready');
    vi.unstubAllGlobals();
    routerId = 'osrm';
  });
});
