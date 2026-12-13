// Part 7: the day facts (§5.1). Made from a raw day, stored, read back the same; the minute samples hold the track's
// miles and holes as the steps do; a stored copy that is not facts of this version is left out. Everything made up.
import { describe, expect, it } from 'vitest';
import { WORK } from '../../../src/config';
import { prepareDay } from '../../../src/trip/tripData';
import type { RecordedDay, TrackPoint } from '../../../src/trip/types';
import { factsByDate, factsOf, holesOf, parseFacts, samplesOf, stepsOf, type DayFacts } from '../../../src/work/dayFacts';
import { FactsStore, memoryFactsDb } from '../../../src/work/factsStore';
import { gpsFromSteps } from '../../../src/work/miles';
import { M_PER_MI } from '../../../src/util/units';
import { FIXTURE_FACTS } from './helpers';

const T0 = Date.parse('2026-11-16T14:00:00Z');
const pt = (ts: number, lng: number, speedMps: number): TrackPoint => ({ ts, lng, lat: 40, altM: 200, speedMps, bearingDeg: 90, hAccM: 5, pressureHpa: null });

/** 20 min driving at 25 m/s, 10 min standing (a fix every 30 s), the logger off 40 min (parked), 15 min driving. */
function rawDay(): RecordedDay {
  const pts: TrackPoint[] = [];
  const dLng = 25 / (111_320 * Math.cos((40 * Math.PI) / 180)); // 25 m in degrees at 40° N
  let lng = -90, t = T0;
  for (let i = 0; i < 20 * 60; i++) { pts.push(pt(t, lng, 25)); lng += dLng; t += 1000; }
  for (let i = 0; i < 20; i++) { pts.push(pt(t, lng, 0)); t += 30_000; }
  t += 40 * 60_000;
  for (let i = 0; i < 15 * 60; i++) { pts.push(pt(t, lng, 25)); lng += dLng; t += 1000; }
  return { date: '2026-11-16', deviceId: 'TEST-PHONE', source: 'bot', tz: 'America/Chicago', points: pts, motion: [], events: [], vibration: [] };
}

describe('day facts', () => {
  const day = prepareDay(rawDay());
  const facts = factsOf(day, 123);

  it('round-trip: stored as JSON and read back, the facts are the same', () => {
    const back = parseFacts(JSON.parse(JSON.stringify(facts)));
    expect(back).toEqual(facts);
    expect(facts).toMatchObject({ v: WORK.facts.version, date: '2026-11-16', deviceId: 'TEST-PHONE', tz: 'America/Chicago', rows: day.day.points.length, madeAt: 123 });
    expect(JSON.stringify(facts).length).toBeLessThan(WORK.facts.maxBytes);
  });

  it('samples are at most a minute and hold the steps\' metres and seconds', () => {
    expect(facts.samples.every((s) => s.t1 - s.t0 <= WORK.pipeline.sampleS * 1000)).toBe(true);
    const sum = (xs: readonly { driveM?: number; m?: number }[], k: 'driveM' | 'm'): number => xs.reduce((t, x) => t + (x[k] ?? 0), 0);
    expect(sum(facts.samples, 'm')).toBeCloseTo(sum(day.steps, 'driveM'), -1);
    expect(facts.samples.reduce((t, s) => t + s.dt, 0)).toBeCloseTo(day.steps.reduce((t, s) => t + s.dt, 0), 0);
  });

  it('the 40-minute hole with the logger off is one parked hole; the miles over the day match the raw steps', () => {
    expect(facts.holes).toHaveLength(1);
    expect(facts.holes[0]).toMatchObject({ movedM: 0 });
    const holeMin = (facts.holes[0]!.toTs - facts.holes[0]!.fromTs) / 60_000;
    expect(holeMin).toBeGreaterThanOrEqual(40);
    expect(holeMin).toBeLessThanOrEqual(41);
    const from = T0, to = T0 + 3 * 3_600_000;
    const raw = gpsFromSteps(day.steps)(from, to)!, mine = gpsFromSteps(stepsOf(facts.samples))(from, to)!;
    expect(mine.miles).toBeCloseTo(raw.miles, 1);
    expect(raw.miles).toBeCloseTo((35 * 60 * 25) / M_PER_MI, 0);
  });

  it('a hole where the truck moved keeps its straight-line metres', () => {
    const steps = stepsOf(facts.samples);
    const last = steps[steps.length - 1]!;
    const moved = samplesOf([...steps, { ...last, t0: last.t1 + 600_000, t1: last.t1 + 601_000, lng: last.lng + 0.1, distM: 25, driveM: 25 }]);
    const h = holesOf(moved);
    expect(h).toHaveLength(2);
    expect(h[1]!.movedM).toBeGreaterThan(8000);
  });

  it('stops come with their engine spans', () => {
    expect(facts.stops.length).toBeGreaterThan(0);
    for (const s of facts.stops) expect(s.engineSpans.reduce((t, e) => t + (e.endTs - e.startTs) / 1000, 0)).toBeCloseTo(s.onS + s.offS + s.unknownS, 0);
  });

  it('what is not facts of this version reads as null (made again)', () => {
    expect(parseFacts({ ...facts, v: 2 })).toBeNull();
    expect(parseFacts({ ...facts, date: 'yesterday' })).toBeNull();
    expect(parseFacts({ ...facts, samples: [{ ...facts.samples[0], m: 'far' }] })).toBeNull();
    expect(parseFacts({ ...facts, stops: [{ ...facts.stops[0], kind: 'lunch' }] })).toBeNull();
    expect(parseFacts(null)).toBeNull();
  });

  it('one set per date: the device with the most rows', () => {
    const a: DayFacts = { ...facts, deviceId: 'A', rows: 10 }, b: DayFacts = { ...facts, deviceId: 'B', rows: 20 };
    const nextDay = FIXTURE_FACTS[1]!;
    expect(factsByDate([nextDay, a, b]).map((f) => `${f.date} ${f.deviceId}`)).toEqual(['2026-11-16 B', `${nextDay.date} TEST-PHONE`]);
  });

  it('the fixture\'s six days read back as facts, each well under the size limit', () => {
    expect(FIXTURE_FACTS.map((f) => f.date)).toEqual(['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21']);
    for (const f of FIXTURE_FACTS) expect(JSON.stringify(f).length).toBeLessThan(WORK.facts.maxBytes);
  });
});

describe('the facts store', () => {
  it('keeps one set per device and date, tells its listeners, and leaves out what does not read as facts', async () => {
    const db = memoryFactsDb();
    await db.put('junk', { v: 99 } as unknown as DayFacts);
    const store = new FactsStore(db);
    let told = 0;
    store.subscribe(() => { told++; });
    expect(await store.all()).toEqual([]);
    const f = FIXTURE_FACTS[0]!;
    await store.put(f);
    await store.put({ ...f, rows: f.rows + 1 });
    expect(told).toBe(2);
    expect(store.current()).toHaveLength(1);
    expect(store.current()[0]!.rows).toBe(f.rows + 1);
    expect(await new FactsStore(db).all()).toHaveLength(1);
  });
});
