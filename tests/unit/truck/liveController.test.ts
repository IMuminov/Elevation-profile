import { describe, expect, it } from 'vitest';
import { createStore, defaultState } from '../../../src/state/store';
import { createTruckStore } from '../../../src/truck/state/truckStore';
import { startTruckLive } from '../../../src/truck/live/liveController';
import type { TruckTerrain } from '../../../src/truck/terrain';
import type { GeoFix, Profile, Route, RouteProgress } from '../../../src/types';

const T0 = 1_700_000_000_000;
const fix = (t: number): GeoFix => ({ lngLat: [0, 0], accuracy: 5, heading: 0, speed: 30, timestamp: T0 + t });
const progress = (d: number): RouteProgress => ({ distanceAlong: d, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [0, 0] });

function setup() {
  const store = createStore(defaultState());
  const truck = createTruckStore({ storage: null, now: () => T0 });
  let clock = T0;
  const terrain = {
    stepM: 25,
    distance: new Float64Array([0, 25, 50, 75, 100, 125]),
    fuelGrade: new Float64Array(6).fill(0.01),
    quality: ['reliable', 'reliable', 'reliable', 'reliable', 'reliable', 'reliable'],
  } as unknown as TruckTerrain;
  const stop = startTruckLive({
    store,
    truck,
    now: () => clock,
    buildTerrain: () => terrain,
    visibility: { addEventListener: () => undefined, removeEventListener: () => undefined, hidden: () => false },
  });
  store.set({ profile: { points: [] } as unknown as Profile, liveMode: 'sim' });
  const feed = (ms: number, d: number): void => {
    clock = T0 + ms;
    store.set({ position: fix(ms), progress: progress(d), speedMps: 30 });
  };
  return { store, truck, stop, feed };
}

describe('startTruckLive', () => {
  it('does nothing while neither the page nor tracking is active', () => {
    const { truck, feed, stop } = setup();
    feed(1000, 30);
    expect(truck.get().live).toBeNull();
    stop();
  });

  it('computes a live estimate when the page is active and throttles to ~1 Hz', () => {
    const { truck, feed, stop } = setup();
    truck.set({ pageActive: true });
    feed(1000, 30);
    expect(truck.get().live?.accepted).toBe(true);
    const first = truck.get().live;
    feed(1300, 39); // inside the throttle window
    expect(truck.get().live).toBe(first);
    feed(2100, 63);
    expect(truck.get().live).not.toBe(first);
    expect(truck.get().trip.fuelGal).toBe(0); // not tracking: trip untouched
    stop();
  });

  it('integrates the trip only while tracking, and a route change keeps the totals', () => {
    const { store, truck, feed, stop } = setup();
    truck.set({ tracking: true });
    feed(1000, 30);
    feed(2100, 63);
    feed(3200, 96);
    const fuel = truck.get().trip.fuelGal;
    expect(fuel).toBeGreaterThan(0);
    store.set({ routes: [{} as unknown as Route] });
    expect(truck.get().trip.reroutes).toBe(1);
    expect(truck.get().trip.fuelGal).toBe(fuel);
    stop();
  });
});
