import { describe, expect, it } from 'vitest';
import { activityAt, activityPieces, altDomain, binSeries, dayChartData, nearestAt } from '../../../src/trip/dayChart';
import type { Step } from '../../../src/trip/steps';
import { timelineRow, type TimelineRow } from '../../../src/trip/timeline';
import type { Stop, TrackPoint } from '../../../src/trip/types';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 9, 14);
const row: TimelineRow = {
  date: '2026-12-09', startTs: T0, endTs: T0 + 4 * H, ticks: [],
  pieces: [
    { kind: 'drive', tag: 'cruise', startTs: T0, endTs: T0 + H, left: 0, width: 0.25 },
    { kind: 'stop', tag: 'fuel', ref: 0, startTs: T0 + H, endTs: T0 + 1.5 * H, left: 0.25, width: 0.125 },
    { kind: 'drive', tag: 'city', startTs: T0 + 1.5 * H, endTs: T0 + 1.75 * H, left: 0.375, width: 0.0625 },
    { kind: 'stop', tag: 'delivery', ref: 1, startTs: T0 + 1.75 * H, endTs: T0 + 4 * H, left: 0.4375, width: 0.5625 },
  ],
};

describe('activityPieces', () => {
  it('every driving mode is "drive"; a stop of the held length or more is "held"; stop numbers kept', () => {
    const a = activityPieces(row, 2 * 3600);
    expect(a.map((p) => p.cls)).toEqual(['drive', 'stop', 'drive', 'held']);
    expect(a.map((p) => p.ref)).toEqual([undefined, 0, undefined, 1]);
    expect(activityPieces(row, 3 * 3600).map((p) => p.cls)).toEqual(['drive', 'stop', 'drive', 'stop']);
  });
  it('an overnight stop (22:30–01:00, 2.5 h) is held on both days, though each day holds only part of it (B7)', () => {
    const at = (d: number, hh: number, mm = 0): number => Date.UTC(2026, 11, d, hh, mm);
    const rest: Stop = {
      startTs: at(9, 22, 30), endTs: at(10, 1), lng: 0, lat: 0, kind: 'rest', engine: 'off', engineSource: 'heuristic',
      engineSpans: [], onS: 0, offS: 2.5 * 3600, unknownS: 0,
    };
    const day1 = timelineRow('2026-12-09', 'UTC', [], [rest])!;
    const day2 = timelineRow('2026-12-10', 'UTC', [], [rest])!;
    expect(day1.pieces[0]!.endTs - day1.pieces[0]!.startTs).toBe(1.5 * H);
    expect(day2.pieces[0]!.endTs - day2.pieces[0]!.startTs).toBe(H);
    expect(activityPieces(day1, 2 * 3600).map((p) => [p.cls, p.ref])).toEqual([['held', 0]]);
    expect(activityPieces(day2, 2 * 3600).map((p) => [p.cls, p.ref])).toEqual([['held', 0]]);
    expect(activityPieces(day2, 3 * 3600)[0]!.cls).toBe('stop');
  });
});

describe('binSeries', () => {
  it('weighted means per bin at the bin middle; an empty bin breaks the line into runs', () => {
    const s = [
      { ts: 0, v: 10, w: 1 }, { ts: 30_000, v: 20, w: 3 }, // bin 0: (10 + 60) / 4 = 17.5
      { ts: 60_000, v: 8, w: 1 }, // bin 1
      // bin 2 empty
      { ts: 190_000, v: 4, w: 1 }, // bin 3
      { ts: 500_000, v: 99, w: 1 }, // outside
      { ts: 70_000, v: Number.NaN, w: 1 }, { ts: 80_000, v: 5, w: 0 }, // ignored
    ];
    const runs = binSeries(s, 0, 240_000, 60);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toEqual([{ at: 0.125, v: 17.5 }, { at: 0.375, v: 8 }]);
    expect(runs[1]).toEqual([{ at: 0.875, v: 4 }]);
  });
  it('no span or no bin size → nothing', () => {
    expect(binSeries([{ ts: 0, v: 1, w: 1 }], 10, 10, 60)).toEqual([]);
    expect(binSeries([{ ts: 0, v: 1, w: 1 }], 0, 10, 0)).toEqual([]);
  });
});

describe('dayChartData', () => {
  const step = (t1: number, mps: number, moving = true): Step => ({ t0: t1 - 10_000, t1, dt: 10, distM: mps * 10, speedMps: mps, moving, driveM: moving ? mps * 10 : 0, lng: 0, lat: 0 });
  const pt = (ts: number, altM: number | null): TrackPoint => ({ ts, lng: 0, lat: 0, altM, speedMps: null, bearingDeg: null, hAccM: null, pressureHpa: null });
  it('totals per class, speed with standing steps at 0, altitude from the fixes that have one', () => {
    const steps = [step(T0 + 60_000, 30), step(T0 + 70_000, 30), step(T0 + H + 60_000, 5, false)];
    const pts = [pt(T0 + 60_000, 1000), pt(T0 + 70_000, 1100), pt(T0 + 2 * H, null), pt(T0 + 3 * H, 900)];
    const c = dayChartData(row, steps, pts, { heldMinS: 2 * 3600, binS: 120 });
    expect(c.totals).toEqual({ drive: 1.25 * 3600, stop: 0.5 * 3600, held: 2.25 * 3600 });
    expect(c.topSpeedMps).toBe(30);
    expect(c.speed.flat().map((p) => p.v)).toEqual([30, 0]);
    expect(c.altRange).toEqual([900, 1050]);
  });
  it('no fixes → no lines', () => {
    const c = dayChartData(row, [], []);
    expect(c.speed).toEqual([]);
    expect(c.topSpeedMps).toBeNull();
    expect(c.altRange).toBeNull();
  });
});

describe('nearestAt / activityAt', () => {
  const runs = [[{ at: 0.1, v: 1 }, { at: 0.2, v: 2 }], [{ at: 0.8, v: 8 }]];
  it('the nearest point within the gap, else nothing', () => {
    expect(nearestAt(runs, 0.18, 0.05)).toEqual({ at: 0.2, v: 2 });
    expect(nearestAt(runs, 0.5, 0.05)).toBeNull();
    expect(nearestAt([], 0.5, 1)).toBeNull();
  });
  it('the activity piece under a position', () => {
    const a = activityPieces(row, 7200);
    expect(activityAt(a, 0.3)?.ref).toBe(0);
    expect(activityAt(a, 0.1)?.cls).toBe('drive');
    expect(activityAt(a.slice(0, 1), 0.9)).toBeNull();
  });
});

describe('altDomain', () => {
  it('a range wider than the floor is kept; a narrower one is widened about its middle', () => {
    expect(altDomain([900, 1100], 30)).toEqual([900, 1100]);
    expect(altDomain([1000, 1010], 30)).toEqual([990, 1020]);
  });
  it('a flat day (one altitude) sits in the middle of the floor span, not on the baseline', () => {
    const [d0, d1] = altDomain([1100.5, 1100.5], 30);
    expect(d1 - d0).toBe(30);
    expect((1100.5 - d0) / (d1 - d0)).toBe(0.5);
  });
});
