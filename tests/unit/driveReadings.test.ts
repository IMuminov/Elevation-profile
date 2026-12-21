import { beforeAll, describe, expect, it } from 'vitest';
import { driveReadings } from '../../src/live/driveReadings';
import { computeLookahead } from '../../src/live/lookahead';
import { defaultState, type AppState } from '../../src/state/store';
import type { Profile, RouteProgress } from '../../src/types';
import { EAST, makeProfile } from './liveHelpers';

// flat 5 km, +6 % for 2 km, flat 3 km, −7 % for 1.5 km (11.5 km total)
const elev = (d: number) => {
  if (d <= 5000) return 100;
  if (d <= 7000) return 100 + 0.06 * (d - 5000);
  if (d <= 10000) return 220;
  return 220 - 0.07 * (d - 10000);
};
const NOW = 1_000_000;

describe('driveReadings', () => {
  let p: Profile;
  beforeAll(async () => {
    p = await makeProfile([[-100, 40], [-100 + EAST(11500), 40]], elev);
  });
  const at = (d: number, over: Partial<AppState> = {}, prog: Partial<RouteProgress> = {}): AppState => ({
    ...defaultState(),
    profile: p,
    liveMode: 'gps',
    position: { lngLat: [-100, 40], accuracy: 5, heading: null, speed: null, timestamp: NOW },
    progress: { distanceAlong: d, offsetMeters: 0, segmentIndex: 0, offRoute: false, snapped: [-100, 40], ...prog },
    lookahead: computeLookahead(p, d, 16093),
    ...over,
  });

  it('not driving: dashes and no notices', () => {
    const r = driveReadings({ ...defaultState(), profile: p }, NOW);
    expect(r.grade.text).toBe('—');
    expect(r.offRoute).toBeNull();
    expect(r.waiting).toBe(false);
  });
  it('driving: the grade under the truck, with its direction', () => {
    expect(driveReadings(at(1000), NOW).grade.dir).toBe('level');
    const up = driveReadings(at(6000), NOW).grade;
    expect(up.dir).toBe('up');
    expect(up.text).toMatch(/^\+\d\.\d%$/);
    expect(up.value).toBeGreaterThan(5);
    const down = driveReadings(at(10500), NOW).grade;
    expect(down.dir).toBe('down');
    expect(down.text).toMatch(/^−\d\.\d%$/);
  });
  it('off the route: says so, and the grade that would be wrong is a dash', () => {
    const r = driveReadings(at(1000, { rerouteStatus: 'loading' }, { offRoute: true, offsetMeters: 800 }), NOW);
    expect(r.offRoute).toEqual({ text: 'Off route · 0.5 mi away', finding: true, failed: false });
    expect(r.grade.text).toBe('—');
  });
  it('an old position is waiting for GPS', () => {
    const r = driveReadings(at(1000), NOW + 60_000);
    expect(r.waiting).toBe(true);
    expect(r.grade.text).toBe('—');
    expect(driveReadings(at(1000, { position: null }), NOW).waiting).toBe(true);
  });
});
