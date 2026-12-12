import { beforeAll, describe, expect, it } from 'vitest';
import { REROUTE } from '../../src/config';
import { remainingStops, rerouteWaitMs, shouldAutoReroute, startHeading, stopsAlong, type RerouteGate } from '../../src/live/reroute';
import type { GeoFix, LngLat, Profile, RouteProgress, Waypoint } from '../../src/types';
import { EAST, NORTH, makeProfile } from './liveHelpers';

const x = (m: number): LngLat => [-100 + EAST(m), 40];
const wp = (id: string, p: LngLat): Waypoint => ({ id, lngLat: p, label: id });
const fix = (p: LngLat, extra: Partial<GeoFix> = {}): GeoFix => ({ lngLat: p, accuracy: 10, heading: null, speed: null, timestamp: 0, ...extra });
const off: RouteProgress = { distanceAlong: 5000, offsetMeters: 900, segmentIndex: 0, offRoute: true, snapped: x(5000) };

describe('reroute decisions', () => {
  let p: Profile;
  beforeAll(async () => {
    p = await makeProfile([x(0), x(10_000), x(20_000)], () => 100);
  });

  const gate = (over: Partial<RerouteGate> = {}): RerouteGate => ({
    liveMode: 'gps', progress: off, position: fix([x(5000)[0], 40 + NORTH(900)]), end: x(20_000),
    inFlight: false, now: 100_000, lastAttemptAt: null, failures: 0, ...over,
  });

  it('asks once the tracker says off route, with GPS live', () => {
    expect(shouldAutoReroute(gate())).toBe(true);
    expect(shouldAutoReroute(gate({ progress: { ...off, offRoute: false } }))).toBe(false);
    expect(shouldAutoReroute(gate({ liveMode: 'sim' }))).toBe(false);
    expect(shouldAutoReroute(gate({ liveMode: 'off' }))).toBe(false);
    expect(shouldAutoReroute(gate({ inFlight: true }))).toBe(false);
  });

  it('not on a vague fix, nor right by the last stop', () => {
    expect(shouldAutoReroute(gate({ position: fix(x(5000), { accuracy: REROUTE.maxAccuracyM + 1 }) }))).toBe(false);
    expect(shouldAutoReroute(gate({ position: fix(x(19_800)) }))).toBe(false);
  });

  it('waits between attempts and backs off after failures', () => {
    expect(rerouteWaitMs(0)).toBe(REROUTE.minGapMs);
    expect(rerouteWaitMs(1)).toBe(REROUTE.minGapMs * 2);
    expect(rerouteWaitMs(10)).toBe(REROUTE.maxBackoffMs);
    expect(shouldAutoReroute(gate({ lastAttemptAt: 100_000 - REROUTE.minGapMs + 1 }))).toBe(false);
    expect(shouldAutoReroute(gate({ lastAttemptAt: 100_000 - REROUTE.minGapMs }))).toBe(true);
    expect(shouldAutoReroute(gate({ lastAttemptAt: 100_000 - REROUTE.minGapMs, failures: 1 }))).toBe(false);
  });

  it('keeps the stops not yet passed, always the last one, never the old start', () => {
    const w = [wp('a', x(0)), wp('v1', x(5000)), wp('v2', x(15_000)), wp('b', x(20_000))];
    expect(stopsAlong(p, [x(5000), x(15_000)]).map((d) => Math.round(d / 100) * 100)).toEqual([5000, 15_000]);
    expect(remainingStops(p, w, 1000).map((s) => s.id)).toEqual(['v1', 'v2', 'b']);
    expect(remainingStops(p, w, 8000).map((s) => s.id)).toEqual(['v2', 'b']);
    expect(remainingStops(p, w, 19_000).map((s) => s.id)).toEqual(['b']);
    // just at a stop is not past it yet
    expect(remainingStops(p, w, 5000 + REROUTE.passedMarginM - 50).map((s) => s.id)).toEqual(['v1', 'v2', 'b']);
  });

  it('sends the heading only when moving and known', () => {
    expect(startHeading(fix(x(0), { heading: 90 }), 20)).toBe(90);
    expect(startHeading(fix(x(0), { heading: -10 }), 20)).toBe(350);
    expect(startHeading(fix(x(0), { heading: 90 }), 1)).toBeUndefined();
    expect(startHeading(fix(x(0), { heading: null }), 20)).toBeUndefined();
    expect(startHeading(fix(x(0), { heading: Number.NaN }), 20)).toBeUndefined();
  });
});
