import { describe, expect, it } from 'vitest';
import { HABITS } from '../../../src/config';
import { habitDays, highwaySpeed, lastAt, weightedMedian } from '../../../src/habits/days';
import { cabSigns, drivenAt, partAt, recordedView, roadItems, usualView, whenDriven, type HabitsView } from '../../../src/habits/dayView';
import { launchesOf } from '../../../src/habits/launches';
import { placeName, topPlaces } from '../../../src/habits/places';
import { clockDiff, clockS, medianClock, trendsOf, usualDay } from '../../../src/habits/usual';
import type { TruckStop } from '../../../src/stops/truckStops';
import type { DayFacts, FactSample } from '../../../src/work/dayFacts';
import { lngFor } from '../work/factsKit';
import { daysFrom, FOUR_WEEKS, HOME, type Row } from './daysKit';

const NOW = Date.parse('2026-12-20T18:00:00Z'), H = 3600;
const kinds = (d: { parts: { kind: string }[] }) => d.parts.map((p) => p.kind).join(' ');
const hours = (d: { parts: { startTs: number; endTs: number }[] }) => d.parts.map((p) => +((p.endTs - p.startTs) / 3.6e6).toFixed(2));

describe('driving days', () => {
  it('cuts the recording at the long rests, and a day into drives and stops', () => {
    const { days, stays } = habitDays(daysFrom(FOUR_WEEKS), NOW);
    expect(days).toHaveLength(FOUR_WEEKS.length);
    const held = days.find((d) => d.startTs === Date.parse('2026-12-15T12:24:00Z'))!;
    expect(kinds(held)).toBe('drive stop drive stop drive');
    expect(hours(held)).toEqual([2.9, 2.34, 2.7, 0.5, 1.4]);
    expect(held.driveS).toBeCloseTo(7 * H, -1);
    expect(held.longestS).toBeCloseTo(2.9 * H, -1);
    expect(held.open).toBe(false);
    expect(held.speedMph).toBeCloseTo(70, 0);
    expect(stays.length).toBe(FOUR_WEEKS.length * 3); // two stops and the night
  });
  it('a day over midnight is one day', () => {
    const { days } = habitDays(daysFrom([['2026-12-10', 26, 3, .5, 3], ['2026-12-12', 26, 3]]), NOW); // 8 PM to 2:30 AM Central
    expect(days.map(hours)).toEqual([[3, 0.5, 3], [3]]);
  });
  it('a wait shorter than the cutoff is part of the drive', () => {
    const { days } = habitDays(daysFrom([['2026-12-10', 12, 2, .1, 2, .2, 1]]), NOW);
    expect(hours(days[0]!)).toEqual([4.1, 0.2, 1]);
  });
  it('a short move in the yard joins the two times parked', () => {
    const { days } = habitDays(daysFrom([['2026-12-10', 12, 2, .3, .005, .5, 2]]), NOW);
    expect(kinds(days[0]!)).toBe('drive stop drive');
  });
  it('a hole the truck moved in is not recorded, and the drives beside it are in no average', () => {
    const facts = daysFrom([['2026-12-10', 12, 6]]).map((f): DayFacts => ({ ...f, samples: f.samples.filter((s) => s.t0 < Date.parse('2026-12-10T14:00:00Z') || s.t0 >= Date.parse('2026-12-10T15:00:00Z')) }));
    const { days } = habitDays(facts, NOW);
    expect(kinds(days[0]!)).toBe('drive gap drive');
    expect(days[0]!.driveS).toBeCloseTo(5 * H, -2);
    expect(days[0]!.parts.map((p) => p.cut ?? false)).toEqual([true, false, true]);
  });
  it('the last day is open until a long rest has passed; too little driving is no day; nothing recorded is nothing', () => {
    const facts = daysFrom([['2026-12-19', 12, 2, .5, 2]]).map((f) => ({ ...f, samples: f.samples.filter((s) => s.t1 <= Date.parse('2026-12-19T16:30:00Z')), stops: f.stops.slice(0, 1) })).slice(0, 1);
    expect(habitDays(facts, Date.parse('2026-12-19T17:00:00Z')).days[0]!.open).toBe(true);
    expect(habitDays(facts, NOW).days[0]!.open).toBe(false);
    expect(habitDays(daysFrom([['2026-12-10', 12, .3]]), NOW).days).toEqual([]);
    expect(habitDays([], NOW)).toEqual({ days: [], stays: [] });
  });
  it('highway speed: the middle one, and the share at 72 or faster', () => {
    const s = (mph: number, mv: number): FactSample => ({ t0: 0, t1: mv * 1000, dt: mv, mv, m: mph * 0.44704 * mv, d: 0, lng: 0, lat: 0, v: 0 });
    const r = highwaySpeed([s(30, 600), s(70, 480), s(71.6, 120)]);
    expect(r.speedMph).toBeCloseTo(70);
    expect(r.fastShare).toBeCloseTo(0.2);
    expect(highwaySpeed([s(30, 60)])).toEqual({ speedMph: null, fastShare: null, highwayS: 0 });
    expect(weightedMedian([])).toBeNull();
    expect(lastAt([s(1, 1)], -5)).toBe(-1);
  });
});

describe('usual and trends', () => {
  const { days } = habitDays(daysFrom(FOUR_WEEKS), NOW);
  it('the usual day is made of middle values, and its drives add up to its hours', () => {
    const u = usualDay(days, NOW)!;
    expect(u.stretchS / H).toBeCloseTo(2.4, 2);
    expect(u.stopS! / H).toBeCloseTo(0.5, 2);
    expect(u.legs.map((l) => l.kind).join(' ')).toBe('drive stop drive stop drive');
    expect(u.legs.filter((l) => l.kind === 'drive').reduce((a, l) => a + l.s, 0)).toBeCloseTo(u.dayS, 3);
    expect(usualDay(days.slice(-2), NOW)).toBeNull();
  });
  it('says the biggest changes, nothing for a steady driver, null with too few days', () => {
    const t = trendsOf(days, NOW)!;
    expect(t.length).toBe(HABITS.trendMax);
    expect(t.map((x) => x.kind).sort()).toEqual(['day', 'start']);
    expect(t.find((x) => x.kind === 'start')!.delta).toBeLessThan(0);
    const steady: Row[] = FOUR_WEEKS.map((r) => [r[0], 13, 2.5, .5, 2.5]);
    expect(trendsOf(habitDays(daysFrom(steady), NOW).days, NOW)).toEqual([]);
    expect(trendsOf(days.slice(-5), NOW)).toBeNull();
  });
  it('times of day around midnight', () => {
    expect(medianClock([23.5 * H, 0.5 * H, 0])! / H % 24).toBeCloseTo(0, 5);
    expect(clockDiff(23 * H, H)).toBe(2 * H);
    expect(clockDiff(H, 23 * H)).toBe(-2 * H);
    expect(clockS(Date.parse('2026-12-15T12:24:00Z'), 'America/Chicago')).toBe(6.4 * H);
    expect(medianClock([])).toBeNull();
  });
});

describe('one day on the page', () => {
  const { days, stays } = habitDays(daysFrom(FOUR_WEEKS), NOW);
  const usual = usualDay(days, NOW)!, at = (d: string) => recordedView(days.find((x) => new Date(x.startTs).toISOString().startsWith(d))!, stays, () => ({ name: 'Pilot', city: 'Amarillo' }));
  const all: HabitsView = { days: [], usual, trends: trendsOf(days, NOW), places: [{ name: 'Pilot', city: 'Amarillo', visits: 3 }], launchS: 48 };
  it('reads as clock hours in the day’s own zone', () => {
    const v = at('2026-12-15');
    expect([v.short, v.title, +v.t0.toFixed(2), +v.t1.toFixed(2)]).toEqual(['15', 'Tue, Dec 15', 6.4, 16.24]);
    expect(v.parts.map((p) => p.held)).toEqual([false, true, false, false, false]);
    expect(v.speedAt!(8)).toBeCloseTo(70, 0);
    expect(v.speedAt!(10)).toBe(0);
    expect(drivenAt(v, 10)).toBeCloseTo(2.9);
    expect(whenDriven(v, 3)).toBeCloseTo(11.74);
    expect(partAt(v, 99)).toBeUndefined();
    expect(v.endPlace).toEqual({ name: 'Pilot', city: 'Amarillo' });
  });
  it('the signs: a recorded day tells of itself, the usual day of the habits; none on top of another', () => {
    const real = cabSigns(at('2026-12-17'), all).map((s) => s.sign.k);
    expect(real).toEqual(['head', 'past', 'stop', 'speed', 'stop', 'end']);
    const signs = cabSigns(usualView(usual), all);
    expect(signs.map((s) => s.sign.k).sort()).toEqual(['end', 'head', 'launch', 'places', 'speed', 'stop', 'stop', 'trend', 'trend']);
    signs.slice(1).forEach((s, i) => expect(s.at - signs[i]!.at).toBeGreaterThan(0.2));
    expect(roadItems(at('2026-12-17'), all).map((x) => x.k)).toEqual(['leg', 'past', 'stop', 'leg', 'stop', 'leg', 'end']);
    expect(roadItems(usualView(usual), all).filter((x) => x.k !== 'leg').map((x) => x.k)).toEqual(['stop', 'trend', 'places', 'stop', 'launch', 'trend', 'end']);
  });
});

describe('places', () => {
  const stop = (city: string, lng: number, brand: 'pilot' | 'flyingj' = 'pilot'): TruckStop => ({ ref: '1', brand, name: '', lngLat: [lng, 35.2], street: '', city, state: 'TX' });
  const stops = [stop('Amarillo', HOME), stop('Shamrock', HOME + lngFor(90, 35.2), 'flyingj')];
  const known = [{ at: [HOME + lngFor(200, 35.2), 35.2] as [number, number], name: '1200 Sample Rd', city: 'Tulsa' }];
  it('names a truck stop, a load’s address, and how far the nearest city is; across the country nothing', () => {
    expect(placeName([HOME, 35.201], known, stops)).toEqual({ name: 'Pilot', city: 'Amarillo' });
    expect(placeName([known[0]!.at[0], 35.2], known, stops)).toEqual({ name: '1200 Sample Rd', city: 'Tulsa' });
    expect(placeName([HOME + lngFor(95, 35.2), 35.2], known, stops)).toEqual({ name: 'Near Shamrock', city: 'TX' });
    expect(placeName([HOME + lngFor(250, 35.2), 35.2], known, stops)).toEqual({ name: '160 mi from Shamrock', city: 'TX' });
    expect(placeName([HOME + lngFor(900, 35.2), 35.2], known, stops)).toBeNull();
  });
  it('counts the visits, the most first; one visit is no habit', () => {
    const s = (n: number, lng: number) => ({ startTs: n * 1e6, endTs: n * 1e6 + 9e5, lng, lat: 35.2 });
    const top = topPlaces([s(1, HOME), s(2, stops[1]!.lngLat[0]), s(3, stops[1]!.lngLat[0]), s(4, HOME), s(5, HOME + 0.001), s(6, known[0]!.at[0])], 0, (p) => placeName(p, known, stops));
    expect(top).toEqual([{ name: 'Pilot', city: 'Amarillo', visits: 3 }, { name: 'Flying J', city: 'Shamrock', visits: 2 }]);
    expect(topPlaces([s(1, HOME), s(2, HOME)], 1.5e6, () => null)).toEqual([]);
  });
});

describe('pulling away', () => {
  const run = (mph: (s: number) => number | null, n: number) => Array.from({ length: n }, (_, i) => ({ ts: i * 1000, speedMps: mph(i) === null ? null : mph(i)! * 0.44704 }));
  it('times a run from standing to 50, between the fixes', () => {
    // 1.02 mph a second: still (under 2 mph) at 11 s, 50 mph at 59.02 s
    expect(launchesOf(run((s) => (s < 10 ? 0 : Math.min(70, (s - 10) * 1.02)), 90))).toEqual([48]);
  });
  it('a run broken by traffic, by a hole in the recording, or never finished is none', () => {
    expect(launchesOf(run((s) => (s < 5 ? 0 : s < 30 ? s : s < 40 ? 15 : s), 90))).toEqual([]);
    expect(launchesOf([{ ts: 0, speedMps: 0 }, { ts: 60_000, speedMps: 30 }])).toEqual([]);
    expect(launchesOf(run((s) => Math.min(45, s), 90))).toEqual([]);
    expect(launchesOf(run((s) => s * 0.2, 300))).toEqual([]);
    expect(launchesOf(run(() => null, 5))).toEqual([]);
  });
});
