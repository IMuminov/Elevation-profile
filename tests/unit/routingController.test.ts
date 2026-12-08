// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startRoutingController } from '../../src/routing/controller';
import { createStore, defaultState } from '../../src/state/store';
import type { Route, Waypoint } from '../../src/types';

const route: Route = { coordinates: [[0, 0], [1, 1]], distance: 1000, duration: 60, provider: 'valhalla' };
vi.mock('../../src/routing/index', () => ({
  getRouter: () => ({ id: 'osrm', route: calls }),
}));
const calls = vi.fn(async () => [route]);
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
});
