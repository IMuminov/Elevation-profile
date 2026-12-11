import { describe, expect, it } from 'vitest';
import { analyzeDay } from '../../../src/trip/analyze';
import { heuristicState } from '../../../src/trip/engine';
import { harshEvents } from '../../../src/trip/harsh';
import { modeOf } from '../../../src/trip/segments';
import { detectStops } from '../../../src/trip/stops';
import type { LoggerEvent, MotionSample, RecordedDay, TrackPoint } from '../../../src/trip/types';

const T0 = Date.UTC(2026, 11, 10, 12, 0, 0); // 12:00 UTC
const LAT = 35;
const M_PER_DEG_LNG = 111_320 * Math.cos((LAT * Math.PI) / 180);

/** A synthetic track builder: the truck heads east; speed in m/s per second. */
class Track {
  ts = T0; lng = -101.9; pts: TrackPoint[] = [];
  private push(speed: number): void {
    this.pts.push({ ts: this.ts, lng: this.lng, lat: LAT, altM: null, speedMps: speed, bearingDeg: 90, hAccM: 4, pressureHpa: null });
  }
  /** Parked: a fix every 30 s. */
  park(seconds: number): this { for (let t = 0; t < seconds; t += 30) { this.push(0); this.ts += 30_000; } return this; }
  /** Driving: one fix a second; `speed(i)` gives m/s. */
  drive(seconds: number, speed: (i: number) => number): this {
    for (let i = 0; i < seconds; i++) { const v = speed(i); this.push(v); this.lng += v / M_PER_DEG_LNG; this.ts += 1000; }
    return this;
  }
  cruise(seconds: number, v = 32): this { return this.drive(seconds, (i) => v + 0.3 * Math.sin(i / 7)); }
  /** A traffic-light cycle every `period` s: 20 s standing, then 12 m/s. */
  crawl(seconds: number, period = 60): this { return this.drive(seconds, (i) => (i % period < 20 ? 0 : 12)); }
}

const row = (ts: number, o: Partial<MotionSample> = {}): MotionSample =>
  ({ ts, n: 50, long: 0, lat: 0, vert: 0, longMax: null, longMin: null, latAbsMax: null, vertStd: 0.03, handled: false, ...o });
const parkedRows = (from: number, seconds: number, vertStd: number): MotionSample[] => {
  const r: MotionSample[] = [];
  for (let t = 0; t < seconds; t += 30) r.push(row(from + t * 1000, { vertStd }));
  return r;
};
const day = (pts: TrackPoint[], motion: MotionSample[] = [], events: LoggerEvent[] = []): RecordedDay =>
  ({ date: '2026-12-10', deviceId: 'file', source: 'file', tz: 'UTC', points: pts, motion, events, vibration: [] });

describe('detectStops', () => {
  it('finds a parked hour as one stop at its centre', () => {
    const t = new Track().park(3600);
    const s = detectStops(t.pts);
    expect(s).toHaveLength(1);
    expect(s[0]!.endTs - s[0]!.startTs).toBeGreaterThanOrEqual(3570_000);
    expect(s[0]!.lng).toBeCloseTo(-101.9, 5);
  });
  it('a truck stop between two highway legs is one stop; the legs are not stops', () => {
    const t = new Track().cruise(600).park(1200).cruise(600);
    const s = detectStops(t.pts);
    expect(s).toHaveLength(1);
    const len = (s[0]!.endTs - s[0]!.startTs) / 1000;
    expect(len).toBeGreaterThan(1150);
    expect(len).toBeLessThan(1260);
  });
  it('ignores stands shorter than 3 minutes and fixes with poor accuracy', () => {
    const t = new Track().cruise(300).park(120).cruise(300);
    expect(detectStops(t.pts)).toHaveLength(0);
    const poor = new Track().park(1200);
    poor.pts.forEach((p) => { p.hAccM = 60; });
    expect(detectStops(poor.pts)).toHaveLength(0);
  });
  it('merges stops under two minutes apart at the same place, not far ones', () => {
    const t = new Track().park(600);
    t.ts += 60_000; // a one-minute hole in the fixes
    t.park(600);
    expect(detectStops(t.pts)).toHaveLength(1);
    const far = new Track().park(600); far.ts += 60_000; far.lng += 0.01; far.park(600);
    expect(detectStops(far.pts)).toHaveLength(2);
  });
  it('a city crawl with 20 s lights has no stop', () => {
    expect(detectStops(new Track().crawl(1200).pts)).toHaveLength(0);
  });
});

describe('engine state', () => {
  const parked = (vertStd: number, hour = 12, seconds = 1800) => {
    const t = new Track(); t.ts = Date.UTC(2026, 11, 10, hour, 0, 0); t.park(seconds);
    return analyzeDay(day(t.pts, parkedRows(t.pts[0]!.ts, seconds, vertStd))).stops[0]!;
  };
  it('idle vibration (0.2) is on, a quiet cab (0.03) is off, in between is unknown', () => {
    expect(parked(0.2).engine).toBe('on');
    expect(parked(0.03).engine).toBe('off');
    expect(parked(0.08).engine).toBe('unknown');
    expect(parked(0.2).engineSource).toBe('sensor');
  });
  it('rows at another sample rate or from a handled phone say nothing', () => {
    const t = new Track().park(1800);
    const rows = parkedRows(t.pts[0]!.ts, 1800, 0.2).map((r, i) => (i % 2 ? { ...r, handled: true } : { ...r, n: 125 }));
    const s = analyzeDay(day(t.pts, rows)).stops[0]!;
    expect(s.onS).toBe(0);
    expect(s.engineSource).toBe('heuristic'); // no usable rows left: falls back to the heuristic
  });
  it('a single spike (a person moving in the cab) does not flip the median', () => {
    const t = new Track().park(1800);
    const rows = parkedRows(t.pts[0]!.ts, 1800, 0.03);
    rows[30] = { ...rows[30]!, vertStd: 0.65 };
    const s = analyzeDay(day(t.pts, rows)).stops[0]!;
    expect(s.engine).toBe('off');
    expect(s.onS).toBe(0);
  });
  it('idle then off inside one stop gives two spans with the right seconds', () => {
    const t = new Track().park(3600);
    const rows = [...parkedRows(t.pts[0]!.ts, 1200, 0.2), ...parkedRows(t.pts[0]!.ts + 1200_000, 2400, 0.03)];
    const s = analyzeDay(day(t.pts, rows)).stops[0]!;
    expect(s.engine).toBe('off');
    expect(s.onS).toBeGreaterThan(1000);
    expect(s.onS).toBeLessThan(1300);
    expect(s.offS).toBeGreaterThan(2200);
    expect(s.onS + s.offS + s.unknownS).toBeCloseTo((s.endTs - s.startTs) / 1000, 0);
  });
  it('the owner’s Engine on/off taps win over the sensor', () => {
    const t = new Track().park(1800);
    const rows = parkedRows(t.pts[0]!.ts, 1800, 0.03);
    const ev: LoggerEvent[] = [{ ts: t.pts[0]!.ts + 60_000, type: 'engine_label', detail: 'on' }];
    const s = analyzeDay(day(t.pts, rows, ev)).stops[0]!;
    expect(s.engine).toBe('on');
    expect(s.engineSource).toBe('label');
  });
  it('without rows: a long night stop is off, a short stop on, a midday hour unknown', () => {
    const h = 3_600_000;
    expect(heuristicState(Date.UTC(2026, 11, 10, 23), Date.UTC(2026, 11, 10, 23) + 4 * h, 'UTC')).toBe('off');
    expect(heuristicState(T0, T0 + 10 * 60_000, 'UTC')).toBe('on');
    expect(heuristicState(T0, T0 + h, 'UTC')).toBe('unknown');
    expect(heuristicState(Date.UTC(2026, 11, 10, 23), Date.UTC(2026, 11, 10, 23) + 4 * h, 'Pacific/Honolulu')).toBe('unknown');
  });
});

describe('driving modes and the speed report', () => {
  it('modeOf follows the plan’s thresholds', () => {
    expect(modeOf(71, 2, 0)).toBe('cruise');
    expect(modeOf(71, 8, 0)).toBe('highway-slow');
    expect(modeOf(52, 2, 0)).toBe('highway-slow');
    expect(modeOf(30, 20, 2)).toBe('city');
    expect(modeOf(30, 3, 0.2)).toBe('highway-slow');
    expect(modeOf(6, 3, 5)).toBe('creep');
  });
  it('a highway leg is cruise at 71.6 mph GPS, dash about 75', () => {
    const r = analyzeDay(day(new Track().cruise(1800, 32).pts)).report;
    expect(r.cruiseGpsMph).toBeCloseTo(71.6, 0);
    expect(r.cruiseDashMph).toBeCloseTo(75.1, 0);
    expect(r.bands.cruise.s).toBeGreaterThan(1700);
    expect(r.distanceM).toBeGreaterThan(57_000);
  });
  it('a city crawl is city, with lights counted as standing time', () => {
    const a = analyzeDay(day(new Track().crawl(1200).pts));
    expect(a.segments.every((s) => s.mode === 'city')).toBe(true);
    expect(a.report.standstillS).toBeGreaterThan(350);
    expect(a.report.cruiseGpsMph).toBeNull();
  });
  it('the dash-style average is below the moving average once idling is counted (the owner’s point)', () => {
    const t = new Track().cruise(1800, 32);
    t.park(1800); // engine idling at a stop
    t.cruise(1800, 32);
    const rows = parkedRows(T0 + 1800_000, 1800, 0.2);
    const r = analyzeDay(day(t.pts, rows)).report;
    expect(r.movingAvgMph).toBeCloseTo(71.6, 0);
    expect(r.engineOnAvgMph!.high).toBeLessThan(r.movingAvgMph! - 10);
    expect(r.stopOnS).toBeGreaterThan(1600);
    expect(r.engineOnAvgMph!.low).toBeLessThanOrEqual(r.engineOnAvgMph!.high);
  });
  it('unknown stop time makes the engine-on average a range', () => {
    const t = new Track().cruise(900, 32).park(3600).cruise(900, 32); // midday, no rows: unknown
    const r = analyzeDay(day(t.pts)).report;
    expect(r.stopUnknownS).toBeGreaterThan(3000);
    expect(r.engineOnAvgMph!.low).toBeLessThan(r.engineOnAvgMph!.high);
  });
  it('segments join windows of one mode; a stop splits them', () => {
    const a = analyzeDay(day(new Track().cruise(600).park(600).cruise(600).pts));
    expect(a.segments.filter((s) => s.mode === 'cruise')).toHaveLength(2);
    expect(a.segments[0]!.windows).toBeGreaterThanOrEqual(9);
    expect(a.segments[0]!.posAccelJPerKg).toBeGreaterThanOrEqual(0);
  });
});

describe('harsh events', () => {
  const pts = new Track().cruise(300).pts;
  const at = (s: number) => T0 + s * 1000;
  it('counts hard braking, hard acceleration and cornering on 1 s means while moving', () => {
    const rows = [row(at(10), { long: -2.7 }), row(at(60), { long: 2.2 }), row(at(100), { lat: -2.8 }), row(at(150), { long: -1.5 }), row(at(200), { longMax: 5, longMin: -5 })];
    expect(harshEvents(rows, pts).map((e) => e.kind)).toEqual(['brake', 'accel', 'corner']);
  });
  it('rows of one kind within 3 s are one event with the larger peak', () => {
    const e = harshEvents([row(at(10), { long: -2.6 }), row(at(11), { long: -3.1 }), row(at(12), { long: -2.7 }), row(at(40), { long: -2.6 })], pts);
    expect(e).toHaveLength(2);
    expect(e[0]!.peakMps2).toBe(-3.1);
  });
  it('ignores handled rows and rows while parked', () => {
    const parkedPts = new Track().park(600).pts;
    expect(harshEvents([row(T0 + 60_000, { long: -3 })], parkedPts)).toHaveLength(0);
    expect(harshEvents([row(at(10), { long: -3, handled: true })], pts)).toHaveLength(0);
  });
  it('reports events per 100 miles in the day analysis', () => {
    const rows = [row(at(10), { long: -2.7 })];
    const a = analyzeDay(day(pts, rows));
    expect(a.report.harsh.total).toBe(1);
    expect(a.report.harsh.byKind.brake).toBe(1);
    expect(a.report.harsh.per100Mi).toBeGreaterThan(0);
  });
});
