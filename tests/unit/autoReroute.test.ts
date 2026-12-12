// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startAutoReroute } from '../../src/live/autoReroute';
import { startLiveController } from '../../src/live/controller';
import { startProfileController } from '../../src/profile/controller';
import { startRoutingController } from '../../src/routing/controller';
import type { RouteOptions, RoutingProvider } from '../../src/routing/types';
import { RoutingError } from '../../src/routing/types';
import { createStore, defaultState } from '../../src/state/store';
import type { LngLat, Profile, Route, Waypoint } from '../../src/types';
import { EAST, NORTH, makeProfile } from './liveHelpers';

const x = (m: number, northM = 0): LngLat => [-100 + EAST(m), 40 + NORTH(northM)];
const wp = (id: string, p: LngLat): Waypoint => ({ id, lngLat: p, label: id });
const straight = (pts: LngLat[]): Route => ({ coordinates: pts, distance: 0, duration: 0, provider: 'valhalla' });

// the planned route (what the user's route request gets)
const planned = straight([x(0), x(10_000), x(20_000)]);
const userRouter = vi.fn(async (): Promise<Route[]> => [planned]);
vi.mock('../../src/routing/index', () => ({ getRouter: () => ({ id: 'osrm', route: userRouter }) }));

const build = async (r: Route): Promise<Profile> => makeProfile(r.coordinates, () => 100);

afterEach(() => {
  userRouter.mockClear();
  vi.useRealTimers();
});

async function setup(reroute: RoutingProvider['route']) {
  vi.useFakeTimers();
  const store = createStore(defaultState());
  const routing = startRoutingController(store);
  const profiles = startProfileController(store, build);
  startLiveController(store);
  const notes: string[] = [];
  const auto = startAutoReroute({
    store, routing, profiles, build,
    router: () => ({ id: 'valhalla', route: reroute }),
    notify: (m) => notes.push(m),
  });
  const w = [wp('a', x(0)), wp('v', x(5000)), wp('b', x(20_000))];
  store.set({ slots: { start: w[0]!, via: [w[1]!], end: w[2]! }, waypoints: w });
  await vi.advanceTimersByTimeAsync(1000);
  expect(store.get().profile).not.toBeNull();
  store.set({ liveMode: 'gps' });
  let t = 0;
  const drive = (p: LngLat, heading = 90) =>
    store.set({ position: { lngLat: p, accuracy: 10, heading, speed: 25, timestamp: (t += 1000) } });
  return { store, auto, drive, notes };
}

describe('automatic reroute', () => {
  it('off the route: new route from here to the stops ahead; the profile never blanks and live keeps running', async () => {
    const asked: Array<{ pts: LngLat[]; opts: RouteOptions }> = [];
    const { store, drive, notes } = await setup(async (pts, opts) => {
      asked.push({ pts, opts });
      return [straight([pts[0]!, x(12_000, 1000), pts[pts.length - 1]!])];
    });
    const seen: Array<Profile | null> = [];
    store.subscribe(['profile'], (s) => seen.push(s.profile));
    const before = store.get().profile;

    drive(x(7000));
    drive(x(8000));
    expect(store.get().progress?.offRoute).toBe(false);
    // a road the router did not pick, 1 km north of the route
    for (let i = 0; i < 3; i++) drive(x(8500 + i * 200, 1000));
    expect(store.get().progress?.offRoute).toBe(true);
    await vi.advanceTimersByTimeAsync(10);

    expect(asked).toHaveLength(1);
    expect(asked[0]!.pts).toHaveLength(2); // the stop at 5 km is behind: only the destination is left
    expect(asked[0]!.pts[1]).toEqual(x(20_000));
    expect(asked[0]!.opts.startHeading).toBe(90);
    const s = store.get();
    expect(s.liveMode).toBe('gps');
    expect(seen).not.toContain(null);
    expect(s.profile).not.toBe(before);
    expect(s.waypoints.map((w) => w.label)).toEqual(['My location', 'b']);
    expect(s.slots.via).toEqual([]);
    expect(s.drivenBeforeM).toBeGreaterThan(7500);
    expect(s.drivenBeforeM).toBeLessThan(8500);
    expect(s.rerouteStatus).toBe('idle');
    expect(notes.some((n) => /New route/.test(n))).toBe(true);

    // the routing controller takes the new waypoints as its own: no second request
    await vi.advanceTimersByTimeAsync(2000);
    expect(userRouter).toHaveBeenCalledTimes(1);
    expect(store.get().routes).toHaveLength(1);
    // on the new route the tracker is back on
    drive(x(0, 1000).map((v, i) => (i === 0 ? -100 + EAST(9000) : v)) as LngLat);
    expect(store.get().progress?.offRoute).toBe(false);
  });

  it('a failed reroute keeps the old route, says so once and waits longer before the next try', async () => {
    const route = vi.fn(async (): Promise<Route[]> => {
      throw new RoutingError('NETWORK', 'no connection');
    });
    const { store, drive, notes } = await setup(route);
    const before = store.get().profile;
    drive(x(8000));
    for (let i = 0; i < 3; i++) drive(x(8500, 1000));
    await vi.advanceTimersByTimeAsync(10);
    expect(route).toHaveBeenCalledTimes(1);
    expect(store.get().profile).toBe(before);
    expect(store.get().rerouteStatus).toBe('failed');
    expect(store.get().liveMode).toBe('gps');
    expect(notes.filter((n) => /Could not/.test(n))).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(25_000); // past minGap but within the doubled wait
    drive(x(8600, 1000));
    await vi.advanceTimersByTimeAsync(10);
    expect(route).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(20_000);
    drive(x(8700, 1000));
    await vi.advanceTimersByTimeAsync(10);
    expect(route).toHaveBeenCalledTimes(2);
    expect(notes.filter((n) => /Could not/.test(n))).toHaveLength(1);
  });

  it('a route the user sets meanwhile wins over the reroute answer, and resets the distance driven', async () => {
    let release: (r: Route[]) => void = () => {};
    const { store, drive } = await setup((pts) => new Promise((res) => (release = () => res([straight([pts[0]!, x(20_000)])]))));
    drive(x(8000));
    for (let i = 0; i < 3; i++) drive(x(8500, 1000));
    await vi.advanceTimersByTimeAsync(10);
    expect(store.get().rerouteStatus).toBe('loading');
    const mine = [wp('c', x(0)), wp('d', x(10_000))];
    store.set({ waypoints: mine, drivenBeforeM: 123 });
    expect(store.get().rerouteStatus).toBe('idle');
    expect(store.get().drivenBeforeM).toBe(0);
    release([]);
    await vi.advanceTimersByTimeAsync(10);
    expect(store.get().waypoints).toBe(mine);
  });

  it('the button reroutes by hand from the current position', async () => {
    const route = vi.fn(async (pts: LngLat[]): Promise<Route[]> => [straight([pts[0]!, pts[pts.length - 1]!])]);
    const { store, auto, drive } = await setup(route);
    drive(x(3000, 100)); // on the route, before the stop at 5 km
    auto.now();
    await vi.advanceTimersByTimeAsync(10);
    expect(route).toHaveBeenCalledTimes(1);
    expect(store.get().waypoints.map((w) => w.id).slice(1)).toEqual(['v', 'b']);
  });
});
