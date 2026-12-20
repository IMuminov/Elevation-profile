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

  it('not driving: only the route length, the rest is a dash', () => {
    const r = driveReadings({ ...defaultState(), profile: p }, NOW);
    expect(r.left.text).toBe('7');
    expect(r.left.sub).toBe('mi left');
    expect(r.elev.text).toBe('—');
    expect(r.next.text).toBe('—');
    expect(r.offRoute).toBeNull();
    expect(r.waiting).toBe(false);
  });
  it('driving on the flat: the climb ahead, how far and how steep', () => {
    const r = driveReadings(at(1000), NOW);
    expect(r.left.text).toBe('7');
    expect(r.elev.text).toBe('328 ft');
    expect(r.grade.dir).toBe('level');
    expect(r.next.text).toMatch(/^Climb in 2\.\d mi$/);
    expect(r.next.sub).toMatch(/^\d\.\d% for 1\.\d mi$/);
    expect(r.next.dir).toBe('up');
  });
  it('on the climb it is "now", then the descent is next', () => {
    const on = driveReadings(at(6000), NOW);
    expect(on.next.text).toBe('Climb now');
    expect(on.grade.dir).toBe('up');
    const after = driveReadings(at(8000), NOW);
    expect(after.next.text).toMatch(/^Descent in/);
    expect(after.next.dir).toBe('down');
  });
  it('metric', () => {
    const r = driveReadings(at(1000, { units: 'metric' }), NOW);
    expect(r.left).toEqual({ text: '11', sub: 'km left' });
    expect(r.elev.text).toBe('100 m');
  });
  it('off the route: says so, and the readings that would be wrong are dashes', () => {
    const r = driveReadings(at(1000, { rerouteStatus: 'loading' }, { offRoute: true, offsetMeters: 800 }), NOW);
    expect(r.offRoute).toEqual({ text: 'Off route · 0.5 mi away', finding: true, failed: false });
    expect(r.grade.text).toBe('—');
    expect(r.next.text).toBe('—');
  });
  it('an old position is waiting for GPS', () => {
    const r = driveReadings(at(1000), NOW + 60_000);
    expect(r.waiting).toBe(true);
    expect(r.elev.text).toBe('—');
    expect(driveReadings(at(1000, { position: null }), NOW).waiting).toBe(true);
  });
});
