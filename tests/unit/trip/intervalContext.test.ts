// An interval that begins the day before the picked day counts that day's saved track (owner, 2026-12-12: Friday showed
// "The track covers 6 % of this interval" because only Friday's track was counted).
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { computeTrip, contextDates, prepareDay } from '../../../src/trip/tripData';
import type { RecordedDay, TrackPoint } from '../../../src/trip/types';

const HOUR = 3_600_000;
const M_PER_DEG_LNG = 111_320 * Math.cos((35 * Math.PI) / 180);
const iso = (ts: number): string => new Date(ts).toISOString();
const fill = (id: string, ts: number, o: Partial<Fillup> = {}): Fillup => ({
  id, gallons: 80, pricePerGal: 3.5, totalUsd: 280, retailPerGal: null, receiptNo: null, odometer: null,
  when: iso(ts), whenIsNow: true, location: { lat: 35, lng: -101, label: null }, addedAt: '', ...o,
});
/** Driving at 9 m/s, a fix every 2 s, from `from` to `to`. */
function drive(from: number, to: number, lng0: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let t = from, i = 0; t < to; t += 2000, i++) out.push({ ts: t, lng: lng0 + (18 * i) / M_PER_DEG_LNG, lat: 35, altM: null, speedMps: 9, bearingDeg: 90, hAccM: 4, pressureHpa: null });
  return out;
}
const day = (date: string, points: TrackPoint[]): RecordedDay => ({ date, deviceId: 'p', source: 'bot', tz: 'UTC', points, motion: [], events: [], vibration: [] });

const THU = Date.UTC(2026, 11, 10), FRI = Date.UTC(2026, 11, 11);
// fill-ups Thu 03:00 and Fri 01:30 (no trip miles: MPG from the track); the logger on the whole time in between
const thu = prepareDay(day('2026-12-10', drive(THU + 3 * HOUR, FRI, -110)));
const fri = prepareDay(day('2026-12-11', drive(FRI, FRI + 2 * HOUR, -100)));
const fills = [fill('a', THU + 3 * HOUR), fill('b', FRI + 1.5 * HOUR)];

describe('fill-up intervals over days that are not picked', () => {
  it('counts only the picked day without context (the old 6 %)', () => {
    const [i] = computeTrip({ days: [fri], fillups: fills, loads: [] }).intervals;
    expect(i!.coverage).toBeLessThan(0.1);
    expect(i!.flags.some((f) => f.kind === 'low-coverage')).toBe(true);
  });

  it('asks for the day before', () => {
    const r = computeTrip({ days: [fri], fillups: fills, loads: [] });
    expect(contextDates(r)).toContain('2026-12-10');
    expect(contextDates(r)).not.toContain('2026-12-11');
  });

  it('counts the saved day before for coverage and GPS miles, but does not model it from the picked day alone', () => {
    const [i] = computeTrip({ days: [fri], fillups: fills, loads: [], context: [thu] }).intervals;
    expect(i!.coverage).toBeGreaterThan(0.95);
    expect(i!.milesGps!).toBeGreaterThan(400);
    expect(i!.flags.some((f) => f.kind === 'low-coverage')).toBe(false);
    expect(i!.usable).toBe(false);
    expect(i!.flags.map((f) => f.kind)).toEqual(['outside-days']);
  });

  it('is usable when every day it spans is picked', () => {
    const [i] = computeTrip({ days: [thu, fri], fillups: fills, loads: [] }).intervals;
    expect(i!.coverage).toBeGreaterThan(0.95);
    expect(i!.usable).toBe(true);
  });
});
