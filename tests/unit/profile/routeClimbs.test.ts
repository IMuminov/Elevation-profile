import { describe, expect, it, vi } from 'vitest';
import { createRouteClimbs } from '../../../src/profile/routeClimbs';
import { createStore, defaultState, type AppState } from '../../../src/state/store';
import type { Profile, Route } from '../../../src/types';

const route = (d: number): Route => ({ coordinates: [[0, 0], [1, 1]], distance: d, duration: 60, provider: 'osrm' });
const profileOf = (ascent: number): Profile => ({ stats: { ascent } } as unknown as Profile);
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('the climb of every route', () => {
  it('takes the selected route from its chart, then measures the others one at a time', async () => {
    const routes = [route(1), route(2), route(3)];
    const store = createStore({ ...defaultState(), routes, activeRouteIndex: 0 } as AppState);
    const build = vi.fn(async (r: Route) => profileOf(r.distance * 100));
    const climbs = createRouteClimbs(store, build as never);
    expect(climbs.get(1)).toBeNull();
    store.set({ profile: profileOf(42), profileStatus: 'ready' });
    await flush();
    expect(climbs.get(0)).toBe(42);
    expect(climbs.get(1)).toBe(200);
    expect(climbs.get(2)).toBe(300);
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('measures nothing more for a single route, and a failure reads as unknown', async () => {
    const one = createStore({ ...defaultState(), routes: [route(1)], profile: profileOf(5), profileStatus: 'ready' } as AppState);
    const b1 = vi.fn();
    expect(createRouteClimbs(one, b1 as never).get(0)).toBe(5);
    expect(b1).not.toHaveBeenCalled();
    const two = createStore({ ...defaultState(), routes: [route(1), route(2)], activeRouteIndex: 0 } as AppState);
    const climbs = createRouteClimbs(two, (async () => { throw new Error('no tiles'); }) as never);
    two.set({ profile: profileOf(5), profileStatus: 'ready' });
    await flush();
    expect(climbs.get(1)).toBeNull();
  });
});
