import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { importFiles } from '../../../src/trip/importFiles';
import { buildLoadPlaces, relevantLoads } from '../../../src/trip/loadPlaces';
import { timelineRow } from '../../../src/trip/timeline';
import { computeTrip, mergedDay, prepareDay, type DayData, type TripResult } from '../../../src/trip/tripData';
import { fmtDur, fmtMiles, fmtRange } from '../../../src/trip/tripFormat';
import type { Stop } from '../../../src/trip/types';

// the synthetic story day (scripts/make-trip-story-fixture.mjs): fuel → pickup → highway → fuel → delivery (detention)
const FX = 'tests/fixtures/trip/';
const story = JSON.parse(readFileSync(`${FX}story.json`, 'utf8')) as {
  places: Record<'pickup' | 'delivery' | 'fuel1' | 'fuel2', [number, number]>; fillups: Fillup[]; load: Load;
};
// labels as Photon gives them (name, city, state): a hit must be in the stop's state
const search = async (q: string) => [/AMARILLO/i.test(q) ? { label: 'Amarillo, Texas', kind: 'x', lngLat: story.places.pickup } : { label: 'Wichita Falls, Texas', kind: 'x', lngLat: story.places.delivery }];

let data: DayData;
let result: TripResult;
beforeAll(async () => {
  const bytes = new Uint8Array(readFileSync(`${FX}trip-story-2026-12-09.zip`));
  const { days } = await importFiles([{ name: 'trip-story-2026-12-09.zip', bytes }]);
  data = prepareDay({ ...days[0]!, tz: 'America/Chicago' });
  const { places } = await buildLoadPlaces([story.load], search);
  result = computeTrip({ days: [data], fillups: story.fillups, loads: places });
});

describe('the story day through analyzeDay + linkTrip', () => {
  it('finds the four stops and their kinds', () => {
    expect(result.links.stops.map((s) => s.kind)).toEqual(['fuel', 'pickup', 'fuel', 'delivery']);
    expect(result.links.stops[1]).toMatchObject({ loadId: 'L1', placeLabel: 'Amarillo, TX' });
  });
  it('idle at the pickup is on for about 12 minutes, off after', () => {
    const p = result.links.stops[1]!;
    expect(p.onS / 60).toBeGreaterThan(9);
    expect(p.onS / 60).toBeLessThan(16);
    expect(p.offS / 60).toBeGreaterThan(55);
  });
  it('detention at the delivery is the time on site beyond two hours', () => {
    const d = result.links.detentions.find((x) => x.kind === 'delivery')!;
    expect(d.onSiteS / 3600).toBeCloseTo(3.17, 1);
    expect(d.detentionS / 60).toBeGreaterThan(65);
    expect(d.detentionS / 60).toBeLessThan(75);
    expect(d.text).toContain('Wichita Falls, TX');
    expect(result.links.detentions.find((x) => x.kind === 'pickup')!.detentionS).toBe(0);
  });
  it('the fill-up interval between the two fuel stops is measured and usable; the date-only one is not', () => {
    const [a, b] = [...result.intervals].sort((x, y) => x.toTs - y.toTs);
    expect(a!.usable).toBe(false);
    expect(a!.flags.map((f) => f.kind)).toContain('time-approximate');
    expect(b!.usable).toBe(true);
    expect(b!.mpg).toBeGreaterThan(6.5);
    expect(b!.mpg).toBeLessThan(7.5);
    expect(b!.coverage).toBeGreaterThan(0.95);
  });
  it('stats: cruise is the 71.5 mph the track was made with; harsh events are counted', () => {
    expect(result.stats.cruiseGpsMph).toBeGreaterThan(70);
    expect(result.stats.cruiseGpsMph).toBeLessThan(73);
    expect(result.stats.cruiseDashMph!).toBeGreaterThan(result.stats.cruiseGpsMph!);
    expect(result.stats.harsh.total).toBe(3);
    expect(result.stats.distanceM / 1609.344).toBeGreaterThan(190);
    expect(result.stats.idle.highS).toBeGreaterThanOrEqual(result.stats.idle.lowS);
  });
  it('one timeline row for the day, from 8 AM-ish, with numbered stop pieces in order', () => {
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0]!;
    expect(row.date).toBe(data.day.date);
    const stops = row.pieces.filter((p) => p.kind === 'stop');
    expect(stops.map((p) => p.ref)).toEqual([0, 1, 2, 3]);
    expect(row.pieces.some((p) => p.kind === 'drive' && p.tag === 'cruise')).toBe(true);
    for (const p of row.pieces) { expect(p.left).toBeGreaterThanOrEqual(0); expect(p.left + p.width).toBeLessThanOrEqual(1.0001); }
    expect(row.ticks.length).toBeLessThanOrEqual(6);
  });
  it('nothing is linked to loads when none are given, and the same days with no fill-ups have no intervals', () => {
    const r = computeTrip({ days: [data], fillups: [], loads: [] });
    expect(r.links.detentions).toEqual([]);
    expect(r.intervals).toEqual([]);
    expect(r.links.stops.map((s) => s.kind)).not.toContain('pickup');
  });
});

describe('mergedDay', () => {
  it('joins days in date order, sorted by time', () => {
    const a = { ...data.day, date: '2026-12-10', points: data.day.points.slice(0, 3) };
    const m = mergedDay([a, data.day])!;
    expect(m.date).toBe('2026-12-09');
    expect(m.points.length).toBe(data.day.points.length + 3);
    expect(m.points.every((p, i, all) => i === 0 || all[i - 1]!.ts <= p.ts)).toBe(true);
    expect(mergedDay([])).toBeNull();
  });
});

describe('loadPlaces', () => {
  it('geocodes one query at a time, caches, and counts failures without throwing', async () => {
    const asked: string[] = [];
    const cache = new Map();
    const s = async (q: string) => { asked.push(q); return search(q); };
    await buildLoadPlaces([story.load], s, cache);
    await buildLoadPlaces([story.load], s, cache);
    expect(asked).toHaveLength(2);
    const bad = await buildLoadPlaces([story.load], async () => { throw new Error('offline'); });
    expect(bad.failed).toBeGreaterThan(0);
    expect(bad.places[0]!.pickup.at).toBeNull();
    expect(bad.places[0]!.pickup.tz).toBe('America/Chicago');
  });
  it('only loads whose window is near the days are looked up', () => {
    const t = Date.UTC(2026, 11, 9, 16);
    expect(relevantLoads([story.load], t, t + 3600e3)).toHaveLength(1);
    expect(relevantLoads([story.load], t + 10 * 86400e3, t + 11 * 86400e3)).toHaveLength(0);
    expect(relevantLoads([{ ...story.load, pickup: null, delivery: null }], t, t)).toHaveLength(0);
  });
});

describe('timelineRow and formatting', () => {
  const stop = (startTs: number, endTs: number): Stop => ({ startTs, endTs, lng: 0, lat: 0, kind: 'rest', engine: 'off', engineSource: 'sensor', engineSpans: [], onS: 0, offS: endTs - startTs, unknownS: 0 });
  it('a short day gets at least the minimum span; no activity → no row', () => {
    const t = Date.UTC(2026, 5, 1, 15, 10);
    const row = timelineRow('2026-06-01', 'UTC', [], [stop(t, t + 600e3)])!;
    expect((row.endTs - row.startTs) / 3600e3).toBeGreaterThanOrEqual(3);
    expect(row.pieces[0]!.left).toBeCloseTo(10 / 180, 3);
    expect(timelineRow('2026-06-02', 'UTC', [], [stop(t, t + 600e3)])).toBeNull();
  });
  it('a stop across midnight is clipped to each day', () => {
    const t = Date.UTC(2026, 5, 1, 23, 0);
    const s = stop(t, t + 2 * 3600e3);
    expect(timelineRow('2026-06-01', 'UTC', [], [s])!.pieces[0]!.endTs).toBe(Date.UTC(2026, 5, 2));
    expect(timelineRow('2026-06-02', 'UTC', [], [s])!.pieces[0]!.startTs).toBe(Date.UTC(2026, 5, 2));
  });
  it('formats', () => {
    expect(fmtDur(4980)).toBe('1 h 23 min');
    expect(fmtDur(10)).toBe('<1 min');
    expect(fmtRange(600, 600)).toBe('10 min');
    expect(fmtRange(600, 3600)).toBe('10 min – 1 h 00 min');
    expect(fmtMiles(1609.344 * 119)).toBe('119 mi');
    expect(fmtMiles(1609.344 * 6.4)).toBe('6.4 mi');
  });
});

describe('weather in the Trips view (Part 7)', async () => {
  const { computeTripWeather } = await import('../../../src/trip/tripWeather');
  const { WeatherField } = await import('../../../src/weather/field');
  const { samplePoints } = await import('../../../src/weather/samplePoints');
  const { compass, fmtTemp, fmtWind } = await import('../../../src/trip/tripFormat');
  const { airDensityText } = await import('../../../src/trip/weatherText');

  it('formats wind, temperature and compass points', () => {
    expect(fmtWind(4.4704)).toBe('10 mph');
    expect(fmtWind(2.2352)).toBe('5.0 mph');
    expect(fmtTemp(0)).toBe('0°C'); // always Celsius (owner, 2026-12-17)
    expect(fmtTemp(-2.4)).toBe('−2°C');
    expect(compass(225)).toBe('SW'); expect(compass(359)).toBe('N'); expect(compass(-90)).toBe('W');
    expect(airDensityText(1.1)).toBe('10% thinner than standard air (1.225)');
    expect(airDensityText(1.225)).toBe('about the same as standard air (1.225)');
    expect(airDensityText(null)).toBeUndefined();
  });

  it('a westerly wind over the story day: the eastbound legs get a tailwind, readings sit under timeline ticks', () => {
    const first = data.steps[0]!;
    const h = 3_600_000, t0 = Math.floor(first.t0 / h) * h - h;
    const samples = Array.from({ length: 14 }, (_, i) => ({ ts: t0 + i * h, speedMps: 8, dirDeg: 270, gustMps: 12, tempC: 5, precipMm: i === 3 ? 1 : 0, pressureHpa: 900 }));
    const field = new WeatherField(samplePoints(data.steps).map((lngLat) => ({ lngLat, samples, source: 'open-meteo' as const })));
    const w = computeTripWeather(result, field);
    expect(w.segs).toHaveLength(data.analysis.segments.length);
    expect(w.summary.noWeatherShare).toBe(0);
    expect(w.summary.windMps).toBeCloseTo(8 * 0.7386, 2);
    expect(w.summary.rho).toBeGreaterThan(1.0);
    expect(w.summary.rho).toBeLessThan(1.2);
    const row = result.rows[0]!;
    expect(row.ticks.map((t) => w.tickAt(t.ts)).filter(Boolean).length).toBeGreaterThan(0);
    expect(w.tickAt(0)).toBeNull();
  });

  it('the phone\'s live readings for the first half of the day, the backfill after: both used, the share reported', async () => {
    const { combinedWeather } = await import('../../../src/weather/live');
    const steps = data.steps, first = steps[0]!, last = steps[steps.length - 1]!;
    const h = 3_600_000, t0 = Math.floor(first.t0 / h) * h - h;
    const samples = Array.from({ length: 30 }, (_, i) => ({ ts: t0 + i * h, speedMps: 8, dirDeg: 270, gustMps: null, tempC: 5, precipMm: 0, pressureHpa: 900 }));
    const backfill = new WeatherField(samplePoints(steps).map((lngLat) => ({ lngLat, samples, source: 'open-meteo' as const })));
    const half = (first.t0 + last.t1) / 2;
    const live = steps.filter((_, i) => i % 300 === 0 && steps[i]!.t1 < half).map((s) => ({
      ts: s.t1, validTs: null, intervalS: 900, lng: s.lng, lat: s.lat, tempC: -2, rhPct: null, pressureHpa: 890,
      windMps: 6, windDirDeg: 0, gustMps: null, precipMm: 0, rainMm: null, snowCm: null, code: null,
    }));
    expect(live.length).toBeGreaterThan(3);
    const w = computeTripWeather(result, combinedWeather(live, backfill), 'open-meteo');
    expect(w.source).toBe('phone');
    expect(w.backfill).toBe('open-meteo');
    expect(w.summary.liveShare).toBeGreaterThan(0.1);
    expect(w.summary.liveShare).toBeLessThan(0.9);
    expect(w.segs.some((s) => s.source === 'phone') && w.segs.some((s) => s.source === 'open-meteo')).toBe(true);
    expect(w.summary.tempMinC).toBe(-2); // the phone's reading
    expect(w.summary.tempMaxC).toBeCloseTo(5, 9); // the backfill's
  });
});
