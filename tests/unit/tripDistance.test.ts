import { describe, expect, it } from 'vitest';
import { tripDistance } from '../../src/live/tripDistance';

describe('tripDistance', () => {
  it('no reroute: the route itself', () => {
    expect(tripDistance(null, 100_000, 40_000)).toEqual({ alongM: 40_000, totalM: 100_000 });
  });
  it('after a reroute: the first route length stays the total; done = total minus the miles left', () => {
    // planned 100 km; rerouted 60 km in onto a 45 km route, 5 km along it → 40 km left
    expect(tripDistance(100_000, 45_000, 5_000)).toEqual({ alongM: 60_000, totalM: 100_000 });
  });
  it('a longer road than planned: never below 0, never above the total', () => {
    expect(tripDistance(100_000, 130_000, 0)).toEqual({ alongM: 0, totalM: 100_000 });
    expect(tripDistance(100_000, 45_000, 50_000)).toEqual({ alongM: 100_000, totalM: 100_000 });
  });
  it('arrives at 100 % at the end of the current route', () => {
    expect(tripDistance(100_000, 20_000, 20_000).alongM).toBe(100_000);
  });
});
