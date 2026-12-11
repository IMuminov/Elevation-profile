import { describe, expect, it } from 'vitest';
import { asosUrl, iemSource, nearestStations, parseAsosCsv, parseNetwork, stationPressureHpa } from '../../../src/weather/iem';
import { openMeteoSource, openMeteoUrl, parseOpenMeteo } from '../../../src/weather/openMeteo';
import { memoryWeatherCache } from '../../../src/weather/cache';
import { loadWeather, WeatherUnavailable } from '../../../src/weather/service';
import { statesNear } from '../../../src/weather/states';
import type { WeatherSource } from '../../../src/weather/types';
import type { Step } from '../../../src/trip/steps';

const T0 = Date.UTC(2026, 11, 9, 12);
const om = (lat: number, lng: number) => ({
  latitude: lat, longitude: lng,
  hourly: {
    time: ['2026-12-09T12:00', '2026-12-09T13:00', '2026-12-09T14:00'],
    wind_speed_10m: [5, 6, null], wind_direction_10m: [180, 190, 200], wind_gusts_10m: [8, 9, 10],
    temperature_2m: [10, 11, 12], precipitation: [0, 0.4, 0], surface_pressure: [900, 899, 898],
  },
});

describe('Open-Meteo', () => {
  it('builds the plan URL: all points in one call, m/s, GMT, rounded cells', () => {
    const u = openMeteoUrl('https://x.test/v1', [[-101.875, 35.125], [-101.625, 35.375]], T0, T0 + 86_400_000);
    expect(u).toBe('https://x.test/v1?latitude=35.125,35.375&longitude=-101.875,-101.625&start_date=2026-12-09&end_date=2026-12-10&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,temperature_2m,precipitation,surface_pressure&wind_speed_unit=ms&timezone=GMT');
  });
  it('parses an array or a single object, keeps the place the model answered for, drops hours without wind', () => {
    const a = parseOpenMeteo([om(35.2, -101.8), om(35.3, -101.5)], 'open-meteo');
    expect(a).toHaveLength(2);
    expect(a[0]!.lngLat).toEqual([-101.8, 35.2]);
    expect(a[0]!.samples).toHaveLength(2);
    expect(a[0]!.samples[1]).toMatchObject({ ts: Date.UTC(2026, 11, 9, 13), speedMps: 6, dirDeg: 190, precipMm: 0.4, pressureHpa: 899 });
    expect(parseOpenMeteo(om(35, -101), 'open-meteo')).toHaveLength(1);
    expect(parseOpenMeteo({ error: true, reason: 'x' }, 'open-meteo')).toEqual([]);
    expect(parseOpenMeteo(null, 'open-meteo')).toEqual([]);
  });
  it('splits many points into several calls', async () => {
    const calls: string[] = [];
    const src = openMeteoSource('open-meteo', (async (url: string) => { calls.push(url); return [om(35, -101)]; }) as never);
    const pts = Array.from({ length: 85 }, (_, i) => [-101 + i * 0.25, 35] as [number, number]);
    await src.hourly(pts, T0, T0);
    expect(calls).toHaveLength(3);
  });
});

describe('IEM', () => {
  const csv = 'station,valid,lon,lat,sknt,drct,gust,tmpf,p01i,alti\nAMA,2026-12-09 12:53,-101.7,35.2,10.00,160.00,,50.00,0.00,30.00\nAMA,2026-12-09 13:53,-101.7,35.2,,,,,,\nXXX,2026-12-09 12:53,0,0,5,5,,,,\n';
  const st = new Map([['AMA', { id: 'AMA', lngLat: [-101.7, 35.2] as [number, number], elevationM: 1100 }]]);
  it('converts knots, °F, inches and the altimeter to SI and skips rows without wind or unknown stations', () => {
    const [s] = parseAsosCsv(csv, st);
    expect(s!.samples).toHaveLength(1);
    const x = s!.samples[0]!;
    expect(x.ts).toBe(Date.UTC(2026, 11, 9, 12, 53));
    expect(x.speedMps).toBeCloseTo(5.144, 2);
    expect(x.dirDeg).toBe(160);
    expect(x.tempC).toBeCloseTo(10, 5);
    expect(x.pressureHpa).toBeCloseTo(stationPressureHpa(30, 1100), 5);
    expect(x.pressureHpa).toBeLessThan(900);
    expect(x.pressureHpa).toBeGreaterThan(860);
  });
  it('lists stations and picks the nearest within range', () => {
    const list = parseNetwork({ features: [
      { id: 'AMA', properties: { elevation: 1100 }, geometry: { coordinates: [-101.7, 35.2] } },
      { id: 'DEAD', properties: { elevation: 1, online: false }, geometry: { coordinates: [-101.8, 35.2] } },
      { id: 'FAR', properties: {}, geometry: { coordinates: [-90, 30] } }] });
    expect(list.map((x) => x.id)).toEqual(['AMA', 'FAR']);
    expect(nearestStations([[-101.8, 35.3]], list).map((x) => x.id)).toEqual(['AMA']);
    expect(nearestStations([[-80, 25]], list)).toEqual([]);
  });
  it('the CSV URL follows the plan and ends the day after', () => {
    const u = asosUrl(['AMA', 'LBB'], T0, T0);
    expect(u).toContain('station=AMA&station=LBB');
    expect(u).toContain('year1=2026&month1=12&day1=9&year2=2026&month2=12&day2=10');
    expect(u).toContain('format=onlycomma');
  });
  it('picks states near a point, both sides of a border', () => {
    expect(statesNear([-101.8, 35.2])).toContain('TX');
    expect(statesNear([-103.0, 35.2])).toEqual(expect.arrayContaining(['TX', 'NM']));
  });
  it('end to end with injected fetchers', async () => {
    const src = iemSource({
      json: (async () => ({ features: [{ id: 'AMA', properties: { elevation: 1100 }, geometry: { coordinates: [-101.7, 35.2] } }] })) as never,
      text: async () => csv,
    });
    const out = await src.hourly([[-101.8, 35.3]], T0, T0);
    expect(out).toHaveLength(1);
    expect(out[0]!.source).toBe('iem');
  });
});

const steps: Step[] = [{ t0: T0, t1: T0 + 60_000, dt: 60, distM: 1000, speedMps: 20, moving: true, driveM: 1000, lng: -101.8, lat: 35.2 }];
const fake = (name: WeatherSource['name'], fn: () => Promise<ReturnType<typeof parseOpenMeteo>>): WeatherSource => ({ name, hourly: fn });

describe('loadWeather', () => {
  const now = () => Date.UTC(2026, 11, 20);
  it('uses the first source that answers, and caches finished days', async () => {
    let calls = 0;
    const cache = memoryWeatherCache();
    const src = fake('open-meteo', async () => { calls++; return parseOpenMeteo(om(35.2, -101.8), 'open-meteo'); });
    const f = await loadWeather(steps, { sources: [src], cache, now });
    expect(f.at(-101.8, 35.2, T0 + 1_800_000)).not.toBeNull();
    await loadWeather(steps, { sources: [src], cache, now });
    expect(calls).toBe(1);
  });
  it('falls back to the next source when one fails or is empty', async () => {
    const bad = fake('open-meteo', async () => { throw new Error('503'); });
    const empty = fake('open-meteo-archive', async () => []);
    const good = fake('iem', async () => parseOpenMeteo(om(35.2, -101.8), 'iem'));
    const f = await loadWeather(steps, { sources: [bad, empty, good], cache: memoryWeatherCache(), now });
    expect(f.source).toBe('iem');
  });
  it('does not cache today, and throws WeatherUnavailable with the causes when all fail', async () => {
    let calls = 0;
    const cache = memoryWeatherCache();
    const src = fake('open-meteo', async () => { calls++; return parseOpenMeteo(om(35.2, -101.8), 'open-meteo'); });
    const today = () => T0 + 3_600_000;
    await loadWeather(steps, { sources: [src], cache, now: today });
    await loadWeather(steps, { sources: [src], cache, now: today });
    expect(calls).toBe(2);
    const bad = fake('open-meteo', async () => { throw new Error('down'); });
    await expect(loadWeather(steps, { sources: [bad], cache: memoryWeatherCache(), now })).rejects.toBeInstanceOf(WeatherUnavailable);
  });
  it('a track with no steps asks nothing', async () => {
    const f = await loadWeather([], { sources: [], cache: memoryWeatherCache(), now });
    expect(f.series).toEqual([]);
  });
});
