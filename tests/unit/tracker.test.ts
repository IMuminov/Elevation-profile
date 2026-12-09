import { beforeAll, describe, expect, it } from 'vitest';
import { createTrackerState, updateTracker, type TrackerState } from '../../src/live/tracker';
import type { GeoFix, LngLat, Profile } from '../../src/types';
import { pointAtDistance } from '../../src/util/polyline';
import { EAST, NORTH, makeProfile } from './liveHelpers';

const fix = (lngLat: LngLat): GeoFix => ({ lngLat, accuracy: 5, heading: null, speed: null, timestamp: 0 });
const at = (p: Profile, d: number) =>
  pointAtDistance(
    p.points.map((q) => q.d),
    p.points.map((q) => [q.lng, q.lat] as LngLat),
    d,
  );

describe('tracker: L-shaped route', () => {
  let p: Profile;
  const corner: LngLat = [-100 + EAST(10000), 40];
  beforeAll(async () => {
    p = await makeProfile([[-100, 40], corner, [corner[0], 40 + NORTH(10000)]], () => 100);
  });

  it('snaps near the corner onto the correct leg', () => {
    const r = updateTracker(p, fix([corner[0], 40 + NORTH(50)]), createTrackerState());
    expect(r.progress.distanceAlong).toBeGreaterThan(10020);
    expect(r.progress.distanceAlong).toBeLessThan(10080);
    expect(r.progress.offsetMeters).toBeLessThan(5);
    expect(r.progress.offRoute).toBe(false);
    const r2 = updateTracker(p, fix([-100 + EAST(9950), 40 + NORTH(10)]), createTrackerState());
    expect(r2.progress.distanceAlong).toBeGreaterThan(9900);
    expect(r2.progress.distanceAlong).toBeLessThan(10000);
    expect(r2.progress.offsetMeters).toBeCloseTo(10, -1);
  });

  it('flags off-route only after 3 consecutive far fixes, and resets on return', () => {
    const far: LngLat = [-100 + EAST(5000), 40 + NORTH(400)];
    let st: TrackerState = createTrackerState();
    const flags: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      const r = updateTracker(p, fix(far), st);
      st = r.state;
      flags.push(r.progress.offRoute);
    }
    expect(flags).toEqual([false, false, true]);
    expect(updateTracker(p, fix(at(p, 5000)), st).progress.offRoute).toBe(false);
    expect(updateTracker(p, fix(at(p, 5000)), st).state.offCount).toBe(0);
  });

  it('uses the windowed search when a previous index exists', () => {
    let st = createTrackerState();
    for (let d = 1000; d <= 3000; d += 500) {
      const r = updateTracker(p, fix(at(p, d)), st);
      st = r.state;
      expect(r.progress.distanceAlong).toBeCloseTo(d, -1);
    }
    expect(st.lastIndex).not.toBeNull();
  });
});

describe('tracker: out-and-back on the same road', () => {
  let p: Profile;
  beforeAll(async () => {
    p = await makeProfile(
      [
        [-100, 40],
        [-100 + EAST(17000), 40],
        [-100, 40],
      ],
      () => 100,
    );
  });
  it('stays on the out leg first, then switches to the back leg after the turnaround', () => {
    const total = p.stats.totalDistance;
    let st: TrackerState = { lastIndex: 20, lastDistance: 500, offCount: 0 };
    const seen: number[] = [];
    for (let d = 1000; d <= total - 500; d += 1000) {
      const r = updateTracker(p, fix(at(p, d)), st);
      st = r.state;
      seen.push(r.progress.distanceAlong);
      expect(Math.abs(r.progress.distanceAlong - d)).toBeLessThan(60);
    }
    expect(seen.every((v, i) => i === 0 || v > seen[i - 1]!)).toBe(true);
    expect(seen.at(-1)!).toBeGreaterThan(total * 0.9);
  });
});

describe('advanceProgress', () => {
  it('dead-reckons along the route and stops at the end', async () => {
    const { advanceProgress } = await import('../../src/live/tracker');
    const profile = await makeProfile(
      [
        [-100, 40],
        [-100 + EAST(2000), 40],
      ],
      () => 0,
    );
    const base = { distanceAlong: 100, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [-100, 40] as LngLat };
    const a = advanceProgress(profile, base, 20, 1.5);
    expect(a.distanceAlong).toBeCloseTo(130, 5);
    expect(a.snapped[0]).toBeGreaterThan(-100);
    expect(advanceProgress(profile, base, 0, 3)).toBe(base);
    expect(advanceProgress(profile, base, 20, 1e6).distanceAlong).toBeCloseTo(profile.stats.totalDistance, 3);
  });
});
