import { describe, expect, it } from 'vitest';
import { TRIP } from '../../../src/config';
import { applyEngineHours, engineText, engineTime } from '../../../src/trip/engineHours';
import type { FillupInterval } from '../../../src/trip/intervals';
import type { DriveMode, Segment, Stop } from '../../../src/trip/types';
import { M_PER_MI } from '../../../src/util/units';

const H = 3_600_000;
const T0 = Date.parse('2026-12-11T08:27:00Z');
const iv = (over: Partial<FillupInterval> = {}): FillupInterval => ({
  fromFillupId: 'a', toFillupId: 'b', fromTs: T0, toTs: T0 + 21.7 * H, gallonsMeasured: 80.5,
  milesOdometer: 492 * TRIP.link.groundMilesPerDashMile, milesGps: 400, coverage: 0.85, mpg: 6.04, mpgSource: 'odometer',
  engineMinutes: 17 * 60 + 38, partialIds: [], flags: [], usable: false, gallonsModelled: null, ...over,
});
/** A driving segment of `hours` at `mph` (moving the whole time). */
const seg = (startH: number, hours: number, mph: number, mode: DriveMode = 'cruise'): Segment => ({
  startTs: T0 + startH * H, endTs: T0 + (startH + hours) * H, mode, distanceM: mph * hours * M_PER_MI, movingS: hours * 3600,
  windows: hours * 60, meanSpeedMps: (mph * M_PER_MI) / 3600, posAccelJPerKg: 0, harshEvents: 0,
});
const stop = (startH: number, hours: number, spans: Array<['on' | 'off' | 'unknown', number]>): Stop => {
  let t = T0 + startH * H;
  const engineSpans = spans.map(([state, h]) => { const s = { startTs: t, endTs: t + h * H, state }; t += h * H; return s; });
  const sum = (k: string) => spans.filter(([s]) => s === k).reduce((x, [, h]) => x + h * 3600, 0);
  return { startTs: T0 + startH * H, endTs: T0 + (startH + hours) * H, lng: 0, lat: 0, kind: 'other' as Stop['kind'], engine: 'unknown',
    engineSource: 'sensor', engineSpans, onS: sum('on'), offS: sum('off'), unknownS: sum('unknown') };
};

describe('engine hours → driving and idle', () => {
  // Cheyenne → Salt Lake City: 400 of the 470.6 ground trip miles in the track (6 h 40 min at 60 mph), 16:20 engine hours
  const segs = [seg(1, 4, 60), seg(6, 2, 60, 'highway-slow'), seg(12, 2 / 3, 60, 'city')];
  const stops = [stop(5, 1, [['on', 1]]), stop(8, 4, [['unknown', 4]]), stop(13, 8, [['off', 8]])];

  it('engine-on time is the fact: driving from the track and the missing miles at the running average, the rest idle', () => {
    const t = engineTime(iv(), segs, stops)!;
    expect(t.runMph).toBeCloseTo(60, 6);
    expect(t.runMphSource).toBe('interval');
    expect(t.trackDrivingS).toBeCloseTo((6 + 2 / 3) * 3600, 3);
    expect(t.modeS.cruise).toBeCloseTo(4 * 3600, 3);
    expect(t.untrackedMi).toBeCloseTo(492 * TRIP.link.groundMilesPerDashMile - 400, 6);
    expect(t.untrackedDrivingS).toBeCloseTo((t.untrackedMi / 60) * 3600, 3);
    expect(t.idleS).toBeCloseTo(t.engineS - t.trackDrivingS - t.untrackedDrivingS, 3);
    // 9:47 of idle: 1 h felt on + 4 h unknown at the stops, the rest while the phone recorded nothing
    expect(t.idleAtStopsS).toBeCloseTo(5 * 3600, 3);
    expect(t.idleOffTrackS).toBeCloseTo(t.idleS - 5 * 3600, 3);
    expect(engineText(t)).toMatch(/^Engine hours 16:20: driving .*4:00 highway cruise.*idle 9:47 \(56 %: 5:00 at stops, 4:47 while the phone recorded nothing\)/);
  });
  it('settles the stops\' engine state: unknown idle time becomes on, and the phone never overrules the hours', () => {
    const t = engineTime(iv(), segs, stops)!;
    const out = applyEngineHours(stops, [{ fromTs: T0, toTs: T0 + 21.7 * H, t }]);
    expect(out[1]!.onS).toBeCloseTo(4 * 3600, 3);
    expect(out[1]!.unknownS).toBe(0);
    expect(out[1]!.engineSource).toBe('hours');
    expect(out[2]!.offS).toBeCloseTo(8 * 3600, 3); // off stays off
    // fewer engine hours than the phone felt on: the extra is turned off
    const short = engineTime(iv({ engineMinutes: 7 * 60 + 30 }), segs, stops)!;
    const s2 = applyEngineHours(stops, [{ fromTs: T0, toTs: T0 + 21.7 * H, t: short }]);
    expect(s2[0]!.onS + s2[1]!.onS).toBeCloseTo(short.idleAtStopsS, 3);
    expect(s2[1]!.onS).toBe(0);
  });
  it('without track: the trip miles at the assumed running speed (the bot\'s 55 mph)', () => {
    const t = engineTime(iv({ milesGps: 0 }), [], [])!;
    expect(t.runMphSource).toBe('assumed');
    expect(t.untrackedDrivingS).toBeCloseTo((492 * TRIP.link.groundMilesPerDashMile / TRIP.engineHours.fallbackRunMph) * 3600, 3);
    expect(t.idleOffTrackS).toBeCloseTo(t.idleS, 6);
    expect(engineTime(iv({ engineMinutes: null }), segs, stops)).toBeNull();
  });
});

it('only counts moving seconds of a clipped mixed driving and stop segment', () => {
  const mixed = { ...seg(0,2,30), movingS:3600 };
  const t = engineTime(iv({ toTs:T0+H,engineMinutes:60,milesGps:30,milesOdometer:30 }),[mixed],[])!;
  expect(t.modeS.cruise).toBe(1800);
  expect(t.idleS).toBe(1800);
});
