// Context, grade and speed by kind of road: made-up tracks.
import { describe, expect, it } from 'vitest';
import { contextAt, splitRoute } from '../../../src/driver/context';
import { gradeAt, gradeGroup, rowSpeed } from '../../../src/driver/rowSpeed';
import { learnSpeed } from '../../../src/driver/speed';
import { MPH, row, speed, T0, track } from './kit';
import type { Segment } from '../../../src/trip/types';

const cruise: Segment = { startTs: T0, endTs: T0 + 36e5, mode: 'cruise', distanceM: 0, movingS: 0, windows: 0, meanSpeedMps: 0, posAccelJPerKg: 0, harshEvents: 0 };

describe('context', () => {
  const c = { pins: [[-95, 39] as [number, number]], isUrban: (p: [number, number]) => p[0] > -93 && p[0] < -92 };
  it('is facility, then urban, then open', () => {
    expect(contextAt([-95.1, 39], c)).toBe('facility');
    expect(contextAt([-92.5, 39], c)).toBe('urban');
    expect(contextAt([-90, 39], c)).toBe('open');
  });
  it('splits a planned route the same way', () => {
    const s = splitRoute([[-95, 39], [-91, 39]], c);
    expect(s.facility).toBeGreaterThan(15_000);
    expect(s.facility).toBeLessThan(17_000);
    expect(s.urban / (s.facility + s.urban + s.open)).toBeCloseTo(0.25, 1);
  });
});

describe('grade', () => {
  it('groups and averages a saved profile', () => {
    expect([-5, -3, 0, 3, 5, 7].map(gradeGroup)).toEqual([0, 1, 2, 3, 4, 5]);
    const p = { d: [500, 1000, 1500, 5000], e: [0, 0, 0, 0], g: [1, 2, 3, 6] };
    expect(gradeAt(p, 1000)).toBe(2);
    expect(gradeAt(p, 3000)).toBe(6);
    expect(gradeAt(p, 9000)).toBeNull();
  });
});

describe('a leg', () => {
  const samples = track([[20, 60]]);
  const total = samples.reduce((a, s) => a + s.m, 0);
  const base = { samples, segments: [cruise], context: { pins: [] }, states: null };
  it('sorts the minutes by road and grade', () => {
    const profile = { d: [total / 2, total], e: [0, 0], g: [0, 5] };
    const s = rowSpeed({ ...base, profile });
    expect(s.all.movingS).toBe(1200);
    expect(s.highway.movingS).toBe(1200);
    expect(s.grade![2]!.movingS).toBeGreaterThan(400);
    expect(s.grade![4]!.movingS).toBeGreaterThan(400);
    expect(s.cruiseFlat).toBe(true);
    expect(s.cruise.length).toBeLessThan(20);
    expect(s.daySeconds + s.nightSeconds).toBe(1200);
  });
  it('gives context but no grade without a profile', () => {
    const s = rowSpeed({ ...base, profile: null });
    expect(s.grade).toBeNull();
    expect(s.cruise).toHaveLength(20);
    expect(s.context.open.movingS).toBe(1200);
  });
});

describe('learned speeds', () => {
  const moved = (mph: number) => ({ distanceM: mph * MPH * 1000, movingS: 1000 });
  const mk = (id: string, mph: number, heavy: boolean) => row(id, {
    heavy, recordedM: 100_000, legStartTs: T0, legEndTs: T0 + 5000_000,
    speed: speed({ all: moved(mph), grade: [0, 1, 2, 3, 4, 5].map(() => moved(mph)), cruise: [{ v: mph * MPH, movingS: 600 }], cruiseFlat: true }),
  });
  const rows = [mk('a', 50, true), mk('b', 50, true), mk('c', 50, true), mk('d', 60, false), mk('e', 60, false), mk('f', 60, false)];
  it('keeps heavy and light apart when both have enough', () => {
    const s = learnSpeed(rows, T0, null);
    expect(s.grade[2]!.heavy!.value! / MPH).toBeCloseTo(50);
    expect(s.grade[2]!.light!.value! / MPH).toBeCloseTo(60);
    expect(learnSpeed(rows.slice(0, 5), T0, null).grade[2]!.heavy).toBeNull();
    expect(s.doorToDoor.value).toBeCloseTo(20);
  });
  it('blends the cruising speed with the setting', () => {
    const s = learnSpeed(rows.slice(0, 3), T0 + 10 * 36e5, 70 * MPH);
    expect(s.cruiseBlendedMps! / MPH).toBeCloseTo(60, 1);
    expect(learnSpeed(rows.slice(0, 2), T0, 70 * MPH)).toMatchObject({ cruise: { value: null, loads: 2 }, cruiseBlendedMps: 70 * MPH });
  });
});
