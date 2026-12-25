// Part 8: the trip in time, stops, the 168 hours. The week cut into seven classes adding up to the week; driving off
// the facts; the chart over any span; stop rows numbered as the chart; the trip's track for the map; on the
// fixture's six recorded days, the hours on loads and between loads. Everything is made up.
import { describe, expect, it } from 'vitest';
import { spanBinS, spanChartData } from '../../../src/trip/dayChart';
import { midnightsIn, spanRow } from '../../../src/trip/timeline';
import type { Segment, Stop } from '../../../src/trip/types';
import { stepsOf, type FactSample } from '../../../src/work/dayFacts';
import { drivingOf } from '../../../src/work/driving';
import { buildWork } from '../../../src/work/model';
import { rawCovers, rawPoints, samplePoints } from '../../../src/work/tripTrack';
import type { Phase, TimeSplit, Trip } from '../../../src/work/types';
import { emptyHours, hoursTotalS, weekHours } from '../../../src/work/weekHours';
import { gapHours } from '../../../src/weeks-page/gapScreen';
import { hourParts } from '../../../src/weeks-page/hoursBar';
import { drivingRows } from '../../../src/weeks-page/drivingSection';
import { stopRows, stopWhen } from '../../../src/weeks-page/stopsSection';
import { tripChartData } from '../../../src/weeks-page/tripChart';
import { FIXTURE, FIXTURE_EDITS, FIXTURE_FACTS, FIXTURE_PLACES, load, stop, Z } from './helpers';

const H = 3600;
const WEEK_S = 168 * H;
const split = (o: Partial<TimeSplit>): TimeSplit => ({ movingS: null, stoppedS: null, idleS: null, offS: null, unknownS: null, unrecordedS: null, ...o });
const phase = (kind: Phase['kind'], from: string, to: string | null): Phase => ({ kind, startTs: Z(from), endTs: to === null ? null : Z(to), time: split({}) });
const tripOf = (phases: Phase[], status: Trip['status'] = 'closed'): Trip => ({ ...({} as Trip), id: 'T', status, phases });

describe('weekHours: the calendar week in seven classes', () => {
  // the week of Monday Nov 23, 2026 (Eastern): Nov 23 05:00Z to Nov 30 05:00Z
  const key = '2026-11-23';
  const after = Z('2026-12-10T00:00:00Z');

  it('a past week with nothing in it is 168 h not recorded', () => {
    const h = weekHours(key, [], [], after, null);
    expect(h).toEqual({ ...emptyHours(), unrecordedS: WEEK_S });
  });

  it('the week the clocks go back is 169 h; the week they go forward 167 h', () => {
    expect(hoursTotalS(weekHours('2026-10-26', [], [], after, null))).toBe(169 * H);
    expect(hoursTotalS(weekHours('2026-03-09', [], [], after, null))).toBe(168 * H);
    expect(hoursTotalS(weekHours('2026-03-02', [], [], after, null))).toBe(167 * H);
  });

  it('without a track: the shipper and receiver from the moments, the loaded phase not recorded', () => {
    const t = tripOf([phase('pickup', '2026-11-24T13:00:00Z', '2026-11-24T15:00:00Z'), phase('loaded', '2026-11-24T15:00:00Z', '2026-11-25T15:00:00Z'), phase('delivery', '2026-11-25T15:00:00Z', '2026-11-25T16:30:00Z')]);
    const h = weekHours(key, [t], [], after, null);
    expect(h.onSiteS).toBe(3.5 * H);
    expect(h.loadDrivingS).toBe(0);
    expect(hoursTotalS(h)).toBe(WEEK_S);
    expect(h.unrecordedS).toBe(WEEK_S - 3.5 * H);
  });

  it('with a track: driving, stopped and holes on the load; driving, idle and engine off between loads', () => {
    const t = tripOf([phase('pickup', '2026-11-24T13:00:00Z', '2026-11-24T13:00:00Z'), phase('loaded', '2026-11-24T13:00:00Z', '2026-11-24T23:00:00Z'), phase('delivery', '2026-11-24T23:00:00Z', '2026-11-25T01:00:00Z')]);
    // the loaded phase: 6 h moving, 1 h not recorded, the rest (3 h) stopped
    const time = (a: number, b: number): TimeSplit => (b - a === 10 * H * 1000 ? split({ movingS: 6 * H, stoppedS: 2 * H, idleS: 1 * H, offS: 1 * H, unknownS: 0, unrecordedS: 1 * H }) : split({}));
    const piece = { gapId: 'g', weekKey: key, startTs: Z('2026-11-25T01:00:00Z'), endTs: Z('2026-11-25T11:00:00Z'), emptyMiles: null, fuel: {} as never,
      time: split({ movingS: 2 * H, stoppedS: 7 * H, idleS: 3 * H, offS: 3 * H, unknownS: 1 * H, unrecordedS: 0.5 * H }) };
    const h = weekHours(key, [t], [piece], after, time);
    expect(h).toEqual({
      loadDrivingS: 6 * H, onSiteS: 2 * H, loadStoppedS: 3 * H,
      emptyDrivingS: 2 * H, betweenIdleS: 3 * H, betweenOffS: 4.5 * H, // engine off and not known, and the pause
      unrecordedS: WEEK_S - 22 * H + 1 * H + 0.5 * H, // what no trip or gap holds, and the two holes
      offTruckS: 0,
    });
    expect(hoursTotalS(h)).toBe(WEEK_S);
  });

  it('a trip of the week before counts where its phases lie; the current week ends now; a booked trip counts nothing', () => {
    const t = tripOf([phase('pickup', '2026-11-22T20:00:00Z', '2026-11-23T07:00:00Z'), phase('loaded', '2026-11-23T07:00:00Z', null), phase('delivery', '2026-11-30T00:00:00Z', null)], 'loaded');
    const now = Z('2026-11-24T05:00:00Z'); // Monday + 24 h
    const h = weekHours(key, [t, tripOf([phase('pickup', '2026-11-26T05:00:00Z', null)], 'booked')], [], now, null);
    expect(h.onSiteS).toBe(2 * H); // 05:00Z to 07:00Z of the pickup
    expect(hoursTotalS(h)).toBe(24 * H);
  });
});

describe('on the fixture\'s six recorded days', () => {
  const now = FIXTURE.now;
  const m = buildWork({ loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: FIXTURE_EDITS, facts: FIXTURE_FACTS, places: FIXTURE_PLACES, enrich: {}, now });
  const nov16 = m.weeks.find((w) => w.key === '2026-11-16')!;

  it('every past week\'s hours add up to the week; the recorded week shows hours on loads and between loads', () => {
    for (const w of m.weeks.filter((x) => x.status === 'closed' || x.status === 'settled')) expect(hoursTotalS(w.hours!)).toBeCloseTo(WEEK_S, 3);
    const h = nov16.hours!;
    expect(h.loadDrivingS).toBeGreaterThan(10 * H);
    expect(h.onSiteS).toBeGreaterThan(0);
    expect(h.betweenIdleS + h.betweenOffS + h.emptyDrivingS).toBeGreaterThan(0);
    expect(h.unrecordedS).toBeLessThan(WEEK_S - 24 * H);
    expect(hourParts(h).map((p) => p.s).reduce((a, b) => a + b, 0)).toBeCloseTo(WEEK_S, 3);
  });

  it('the current week is cut at now', () => {
    const cur = m.weeks.find((w) => w.status === 'current')!;
    expect(hoursTotalS(cur.hours!)).toBeCloseTo((now - Z('2026-11-30T05:00:00Z')) / 1000, 3);
  });

  it('a recorded trip has its driving; the chart\'s numbered stops are the Stops section\'s', () => {
    const t = m.trips.find((x) => x.id === 'L4')!;
    expect(t.driving).not.toBeNull();
    expect(t.driving!.movingAvgMph).toBeGreaterThan(30);
    expect(drivingRows(t)[0]!.value).toMatch(/mph$/);
    const c = tripChartData(t, m.track, now)!;
    const rows = stopRows(t.stops, t);
    const numbered = c.activity.filter((p) => p.ref !== undefined);
    expect(numbered.length).toBe(rows.length);
    for (const p of numbered) expect([p.startTs, p.endTs]).toEqual([rows[p.ref!]!.startTs, rows[p.ref!]!.endTs]);
    expect(c.speed.flat().length).toBeGreaterThan(0);
    // its own pickup and delivery carry the detention text
    const own = rows.filter((r) => r.detention);
    expect(own.length).toBe(2);
    expect(own[0]!.detention!.text).toContain(`load ${t.load.loadNo}`);
  });

  it('a trip with no recording has no chart and no driving', () => {
    const t = m.trips.find((x) => x.id === 'L1')!;
    expect(tripChartData(t, m.track, now)).toBeNull();
    expect(t.driving).toBeNull();
    expect(drivingRows(t)[0]!.value).toBe('— no recording');
  });

  it('a gap piece\'s hours: driving, idle, engine off and not recorded add up to the piece', () => {
    const p = m.gaps.flatMap((g) => g.pieces).find((x) => x.time.movingS !== null && x.endTs < now)!;
    const parts = gapHours(p, now)!;
    expect(parts.reduce((s, x) => s + x.s, 0)).toBeCloseTo((p.endTs - p.startTs) / 1000, 3);
  });
});

describe('driving off the facts', () => {
  const t0 = Z('2026-11-24T12:00:00Z');
  const sample = (i: number, mps: number): FactSample => ({ t0: t0 + i * 60_000, t1: t0 + (i + 1) * 60_000, dt: 60, mv: mps > 0 ? 60 : 0, m: mps * 60, d: mps * 60, lng: -80, lat: 40, v: mps });
  const samples = [...Array.from({ length: 30 }, (_, i) => sample(i, 29)), ...Array.from({ length: 30 }, (_, i) => sample(30 + i, 33.5))];
  const seg = (from: number, to: number, mode: Segment['mode'], harsh: number): Segment => ({ startTs: t0 + from * 60_000, endTs: t0 + to * 60_000, mode, distanceM: (to - from) * 60 * 30, movingS: (to - from) * 60, windows: to - from, meanSpeedMps: 30, posAccelJPerKg: 0, harshEvents: harsh });

  it('mean moving speed, cruise, time over the target (72 mph = 32.2 m/s), harsh events', () => {
    const d = drivingOf(samples, [seg(0, 40, 'cruise', 2), seg(40, 60, 'city', 1)], t0, t0 + 3_600_000, 72)!;
    expect(d.movingAvgMph).toBeCloseTo(31.25 / 0.44704, 3);
    expect(d.cruiseGpsMph).toBeCloseTo(30 / 0.44704, 3);
    expect(d.overTargetS).toBe(30 * 60);
    expect(d.harsh).toBe(3);
    expect(d.harshPer100Mi).toBeCloseTo((3 / ((31.25 * 3600) / 1609.344)) * 100, 6);
  });

  it('a span cut through a sample counts its share; no moving time: null', () => {
    const d = drivingOf(samples, [], t0 + 30_000, t0 + 90_000, 72)!;
    expect(d.movingAvgMph).toBeCloseTo(29 / 0.44704, 6);
    expect(d.cruiseGpsMph).toBeNull();
    expect(drivingOf([sample(0, 0)], [], t0, t0 + 60_000)).toBeNull();
  });
});

describe('the chart over any span', () => {
  const zone = 'America/New_York';
  const from = Z('2026-11-24T20:00:00Z'), to = Z('2026-11-26T08:00:00Z'); // Tue 3 PM to Thu 3 AM Eastern

  it('day separators at the local midnights inside the span', () => {
    expect(midnightsIn(from, to, zone)).toEqual([Z('2026-11-25T05:00:00Z'), Z('2026-11-26T05:00:00Z')]);
    expect(midnightsIn(Z('2026-11-25T05:00:00Z'), Z('2026-11-25T06:00:00Z'), zone)).toEqual([]);
  });

  it('a row of the span: pieces cut to it, stops keep their index, ticks on whole local hours', () => {
    const stops: Stop[] = [stop('rest', '2026-11-24T19:00:00Z', '2026-11-24T21:00:00Z'), stop('fuel', '2026-11-25T10:00:00Z', '2026-11-25T10:30:00Z')];
    const r = spanRow(from, to, [], stops, zone)!;
    expect(r.pieces.map((p) => [p.ref, p.startTs, p.endTs])).toEqual([[0, from, Z('2026-11-24T21:00:00Z')], [1, Z('2026-11-25T10:00:00Z'), Z('2026-11-25T10:30:00Z')]]);
    expect(r.pieces[0]!.wholeS).toBe(2 * H);
    expect(r.ticks.length).toBeLessThanOrEqual(6);
    // 36 h: a tick every 12 h, from local midnight (noon and midnight Eastern)
    for (const k of r.ticks) expect(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(k.ts)).toMatch(/^12:00 (AM|PM)$/);
    expect(spanRow(from, from, [], [], zone)).toBeNull();
  });

  it('bins grow with the span; speed from the minute samples', () => {
    expect(spanBinS(3_600_000, 240)).toBe(120);
    expect(spanBinS(3 * 86_400_000, 240)).toBe(1080);
    const samples: FactSample[] = Array.from({ length: 120 }, (_, i) => ({ t0: from + i * 60_000, t1: from + (i + 1) * 60_000, dt: 60, mv: 60, m: 1500, d: 1500, lng: -80, lat: 40, v: 25 }));
    const c = spanChartData({ startTs: from, endTs: to }, stepsOf(samples), [], [], { tz: zone, maxBins: 240 })!;
    expect(c.binS).toBe(540); // 36 h ÷ 240 bins
    expect(c.midnights.map((m) => m.ts)).toEqual(midnightsIn(from, to, zone));
    expect(c.topSpeedMps).toBeCloseTo(25, 6);
    expect(c.altRange).toBeNull();
  });
});

describe('stop rows and the map track', () => {
  it('a stop over midnight names both days; the trip\'s own delivery gets the detention line', () => {
    const t = { ...({} as Trip), id: 'D', load: load('D', '11-24-2026 08:00', '11-25-2026 08:00') };
    const s = stop('delivery', '2026-11-25T03:00:00Z', '2026-11-25T08:15:00Z', 'D');
    expect(stopWhen(s, 'America/New_York')).toBe('Tue, Nov 24, 10:00 PM → Wed, Nov 25, 3:15 AM · 5 h 15 min');
    const [r] = stopRows([s], t);
    expect(r!.title).toBe('1 · Delivery');
    expect(r!.detention!.line).toBe('Detention 3 h 15 min (free 2 h)');
    expect(r!.detention!.text).toContain('Delivery — load TEST-D, Springfield, NJ');
    expect(stopRows([{ ...s, loadId: 'other' }], t)[0]!.detention).toBeNull();
  });

  it('one point a minute from the samples; the raw points when the raw days cover every sample', () => {
    const t0 = Z('2026-11-24T12:00:00Z');
    const samples: FactSample[] = [0, 1, 2].map((i) => ({ t0: t0 + i * 60_000, t1: t0 + (i + 1) * 60_000, dt: 60, mv: 60, m: 900, d: 900, lng: -80 + i / 100, lat: 40, v: 15 }));
    expect(samplePoints(samples, t0, t0 + 120_000).map((p) => p.ts)).toEqual([t0 + 60_000, t0 + 120_000]);
    expect(rawCovers(samples, [{ firstTs: t0, lastTs: t0 + 180_000 }], t0, t0 + 180_000)).toBe(true);
    expect(rawCovers(samples, [{ firstTs: t0 + 60_000, lastTs: t0 + 180_000 }], t0, t0 + 180_000)).toBe(false);
    expect(rawCovers([], [{ firstTs: t0, lastTs: t0 + 1 }], t0, t0 + 1)).toBe(false);
    const pt = (ts: number) => ({ ts, lng: -80, lat: 40, altM: null, speedMps: null, bearingDeg: null, hAccM: null, pressureHpa: null });
    expect(rawPoints([{ points: [pt(t0 + 5), pt(t0 - 5)] }, { points: [pt(t0 + 1)] }], t0, t0 + 10).map((p) => p.ts)).toEqual([t0 + 1, t0 + 5]);
  });
});
