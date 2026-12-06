// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startSimulator } from '../../src/live/simulator';
import { createStore, defaultState } from '../../src/state/store';
import type { Profile } from '../../src/types';
import { haversine } from '../../src/util/geo';
import { EAST, makeProfile } from './liveHelpers';

describe('simulator', () => {
  let p: Profile;
  beforeAll(async () => {
    p = await makeProfile(
      [
        [-100, 40],
        [-100 + EAST(5000), 40],
      ],
      () => 100,
    );
  });
  afterEach(() => vi.useRealTimers());

  it('moves along the route at speed × multiplier', () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    const sim = startSimulator(store, p, { speedMps: 10, jitterM: 0, random: () => 0.5 });
    vi.advanceTimersByTime(10_000);
    expect(sim.distance()).toBeCloseTo(100, 5);
    const pos = store.get().position!;
    expect(haversine([-100, 40], pos.lngLat)).toBeCloseTo(100, 0);
    expect(pos.speed).toBe(10);
    expect(pos.heading).toBeCloseTo(90, 0);
    sim.setMultiplier(10);
    vi.advanceTimersByTime(1000);
    expect(sim.distance()).toBeCloseTo(200, 5);
    sim.stop();
  });

  it('can detour sideways by 400 m', () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    const sim = startSimulator(store, p, { speedMps: 10, jitterM: 0, random: () => 0.5 });
    sim.detour(true);
    vi.advanceTimersByTime(1000);
    const pos = store.get().position!;
    const onRoute = [-100 + EAST(10), 40] as [number, number];
    expect(haversine(onRoute, pos.lngLat)).toBeCloseTo(400, -1);
    sim.stop();
  });

  it('stops at the end and calls onEnd', () => {
    vi.useFakeTimers();
    const store = createStore(defaultState());
    const onEnd = vi.fn();
    const sim = startSimulator(store, p, { speedMps: 1000, jitterM: 0, onEnd });
    vi.advanceTimersByTime(10_000);
    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(sim.distance()).toBeCloseTo(p.stats.totalDistance, 3);
  });
});
