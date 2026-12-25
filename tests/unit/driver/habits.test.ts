// Pace, stops, long rests, idle, and the whole build: made-up data.
import { describe, expect, it } from 'vitest';
import { learnIdle, idleShare, weatherBin } from '../../../src/driver/idle';
import { learnPace, paceFor, paceWindows, windowsAt } from '../../../src/driver/pace';
import { learnRests, restLog } from '../../../src/driver/rests';
import { learnStops } from '../../../src/driver/stops';
import { buildDriver, learnHabits } from '../../../src/driver/build';
import type { PlacedStop, Row } from '../../../src/driver/types';
import { M_PER_MI } from '../../../src/util/units';
import { H, LIMITS, load, loadStop, MIN, row, stop, T0, track, trip } from './kit';

const at = (ts: number) => ({ ts, src: 'gps' as const });

describe('pace windows', () => {
  // 2,300 miles at 60 mph, a stop of 30 minutes after each 500 miles
  const leg = track([[500, 60], [30, 0], [500, 60], [30, 0], [500, 60], [30, 0], [500, 60], [30, 0], [300, 60]]);
  const leaves = [530, 1060, 1590, 2120].map((m) => T0 + m * MIN);
  const input = { samples: leg, holes: [], leaves, startTs: T0, endTs: leg[leg.length - 1]!.t1 };
  const windows = paceWindows(input);

  it('starts one at the leg and after each stop', () => {
    const w = windows.find((x) => x.miles === 1000)!.elapsedS;
    expect(w).toHaveLength(3);
    expect(w[0]).toBeCloseTo((1000 + 30) * 60, -1);
    expect(windows.some((x) => x.miles === 3000)).toBe(false);
    const sum = windowsAt([row('a', { pace: windows, endTs: T0 })], 1000, T0).values.reduce((a, x) => a + x.w, 0);
    expect(sum).toBeCloseTo(1);
  });

  it('skips a window over a hole the truck moved across', () => {
    const hole = { fromTs: T0 + 60 * MIN, toTs: T0 + 61 * MIN, movedM: 5000 };
    expect(paceWindows({ ...input, holes: [hole] }).find((x) => x.miles === 1000)!.elapsedS).toHaveLength(2);
  });

  const paced = (id: string, s: number, band: Row['band']) => row(id, { band, pace: [{ miles: 100, elapsedS: [s] }, { miles: 250, elapsedS: [s * 3] }] });
  it('learns usual and pushing, with a stand-in until three pushed loads', () => {
    const rows = [paced('a', 7000, 'tight'), paced('b', 8000, 'normal'), paced('c', 9000, 'open'), paced('d', 10_000, null)];
    const c = learnPace(rows, T0 + 10 * H)[0]!;
    expect(c).toMatchObject({ usualS: 8000, pushingS: 7000, pushingEstimated: true, fastestS: 7000, loads: 4 });
    const pushed = learnPace([...rows, paced('e', 7200, 'veryTight'), paced('f', 7400, 'tight')], T0 + 10 * H)[0]!;
    expect(pushed).toMatchObject({ pushingS: 7200, pushingEstimated: false });
    expect(learnPace(rows.slice(0, 2), T0)[0]!.usualS).toBeNull();
  });

  it('reads between the distances and beyond the longest', () => {
    const curve = learnPace([paced('a', 6000, null), paced('b', 6000, null), paced('c', 6000, null)], T0 + 10 * H);
    expect(paceFor(curve, 175 * M_PER_MI, 'usualS')).toBeCloseTo(12_000);
    expect(paceFor(curve, 500 * M_PER_MI, 'usualS')).toBeCloseTo(36_000);
    expect(paceFor(curve, 50 * M_PER_MI, 'usualS')).toBeCloseTo(3000);
    expect(paceFor([], 1, 'usualS')).toBeNull();
  });
});

describe('stops', () => {
  const placed = (place: PlacedStop['place'], startTs: number, len: number, on = 0, measured = 0, weather: PlacedStop['weather'] = 'mild'): PlacedStop =>
    ({ startTs, endTs: startTs + len, at: [-90, 39], place, name: null, measuredS: measured, onS: on, weather });
  it('gives rates per driving hour', () => {
    const rows = ['a', 'b', 'c'].map((id) => row(id, {
      band: 'tight', drivingS: 5 * 3600, stops: [placed('truckStop', T0 + H, 30 * MIN), placed('fuel', T0 + 3 * H, 20 * MIN)],
      quickStops: [{ startTs: T0, endTs: T0 + 4 * MIN, lengthS: 240, at: [-90, 39] }],
    }));
    const s = learnStops(rows, T0 + 10 * H);
    expect(s.quickPerDrivingHour.value).toBeCloseTo(0.2);
    expect(s.quickLengthS.value).toBe(240);
    expect(s.pushedStopSPerDrivingHour.value).toBeCloseTo(600);
    expect(s.fuelStopS.value).toBe(1200);
    expect(learnStops(rows.slice(0, 2), T0).quickPerDrivingHour.value).toBeNull();
  });

  it('measures the driving before each long rest, when the recording is whole', () => {
    const samples = [...track([[120, 60]]), ...track([[180, 60]], T0 + 10 * H)];
    const stays = [{ startTs: T0 - 8 * H, endTs: T0, lng: 0, lat: 0 }, { startTs: T0 + 2 * H, endTs: T0 + 10 * H, lng: 0, lat: 0 }, { startTs: T0 + 13 * H, endTs: T0 + 20 * H, lng: 0, lat: 0 }];
    const log = restLog(stays, samples, [], () => 'UTC');
    expect(log.rests.map((r) => r.driveBeforeS)).toEqual([null, 2 * 3600, 3 * 3600]);
    expect(log.rests[1]!.startClockS).toBe(14 * 3600);
    expect(log.restFreeMaxUpTo(T0 + 100 * H)).toBe(3 * 3600);
    const broken = restLog(stays, samples, [{ fromTs: T0 + H, toTs: T0 + H + MIN, movedM: 9000 }], () => 'UTC');
    expect(broken.rests[1]!.driveBeforeS).toBeNull();

    const rest = (driveBeforeS: number, lengthS: number) => ({ startTs: T0, lengthS, startClockS: 3600, driveBeforeS });
    const rows = [row('a', { band: 'normal', rests: [rest(100, 30_000), rest(200, 30_000)] }), row('b', { band: 'open', rests: [rest(300, 40_000)], restFreeMaxS: 900 })];
    expect(learnRests(rows, T0 + 10 * H)).toMatchObject({ count: 3, driveBeforeS: 200, lengthS: 30_000, includesRelaxed: true, startClockS: 3600, longestRestFreeS: 900 });
    expect(learnRests(rows.slice(0, 1), T0).lengthS).toBeNull();
  });

  it('learns how often the engine runs, borrowing when there is too little', () => {
    const rows = [row('a', { stops: [placed('truckStop', T0, 3 * H, 3600, 3 * 3600, 'cold'), placed('receiver', T0 + 3 * H, H, 1800, 3600, 'hot'), placed('fuel', T0 + 4 * H, H)] })];
    const s = learnIdle(rows, []);
    expect(idleShare(s, 'truckStop', 'cold')).toEqual({ share: 1 / 3, from: 'placeAndWeather' });
    expect(idleShare(s, 'truckStop', 'hot')).toEqual({ share: 1 / 3, from: 'place' });
    expect(idleShare(s, 'receiver', 'hot')).toMatchObject({ from: 'all', share: 5400 / 14_400 });
    expect(idleShare(s, 'quick', 'mild')!.share).toBe(1);
    expect(idleShare({ cells: {} }, 'fuel', 'mild')).toBeNull();
    expect(s.dashFactor).toBe(1);
    expect(learnIdle(rows, [{ fromTs: T0, toTs: T0 + 10 * H, idleS: 99_999 }]).dashFactor).toBe(1.3);
    expect(learnIdle(rows, [{ fromTs: T0, toTs: T0 + 10 * H, idleS: 1 }]).dashFactor).toBe(0.7);
    expect(learnIdle(rows, [{ fromTs: T0, toTs: T0 + 100 * H, idleS: 1 }]).dashIntervals).toBe(0);
    expect([weatherBin(-5), weatherBin(15), weatherBin(33), weatherBin(null)]).toEqual(['cold', 'mild', 'hot', 'unknown']);
  });
});

describe('buildDriver', () => {
  // three made-up loads, a week apart: 2 h at the shipper, 5 h of driving
  const made = [0, 1, 2].map((i) => {
    const day = `03/0${2 + i * 2}/2026`;
    const left = Date.parse(`2026-03-0${2 + i * 2}T16:00:00Z`);
    const samples = track([[300, 60]], left);
    const arrived = left + 5 * H;
    const t = trip({
      id: `L${i}`, status: 'closed', load: load({ id: `L${i}`, pickup: loadStop(`${day} 08:00`), delivery: loadStop(`${day} 18:00`), miles: { deadhead: null, loaded: 300, total: null } }),
      pickup: { arrive: at(left - 2 * H), depart: at(left) }, delivery: { arrive: at(arrived), depart: at(arrived + H) },
      miles: { loaded: null, gps: 300, coverage: 1 }, startTs: left - 2 * H, endTs: arrived + H, weekKey: 'w',
      weight: { cargoLb: { v: 40_000, src: 'board', est: false }, grossLb: { v: 75_000, src: 'board', est: false } },
      stops: [stop(left - 2 * H, left)], weather: null,
    });
    return { t, samples };
  });
  const input = {
    model: { trips: made.map((m) => m.t), gaps: [], profiles: {}, track: { samples: made.flatMap((m) => m.samples), segments: [] } },
    facts: [], enrich: {}, truckStops: [], fillups: [], bands: LIMITS, now: T0 + 20 * 24 * H,
  };

  it('makes rows, labels and habits', () => {
    const d = buildDriver(input);
    expect(d.rows).toHaveLength(3);
    expect(d.rows[0]).toMatchObject({ kind: 'trip', heavy: true, drivingS: 5 * 3600 });
    expect(d.rows[0]!.band).toBe(d.labels.get('L0')!.band);
    expect(d.habits.facility.shipper.service).toMatchObject({ value: 2 * 3600, loads: 3 });
    expect(d.habits.pace.find((p) => p.miles === 250)!.usualS).toBeGreaterThan(4 * 3600);
    expect(d.weekBands.get('w')).toBeDefined();
    expect(buildDriver({ ...input, bands: null }).labels.size).toBe(0);
  });

  it('learns only from the rows it is given', () => {
    const d = buildDriver(input);
    expect(learnHabits(d.rows.slice(0, 2), { now: input.now }).speed.moving).toMatchObject({ value: null, loads: 2 });
  });
});
