// The current weather: the URL, the parser and the texts. The answers are made up in Open-Meteo's shape.
import { describe, expect, it } from 'vitest';
import { WEATHER } from '../../../src/config';
import { compassPoint, conditionGlyph, conditionText, detailRows, parseWeatherNow, tileText, weatherDue, weatherNowUrl } from '../../../src/weather/now';

const ANSWER = {
  latitude: 41.25, longitude: -95.75,
  current: {
    time: '2026-12-17T15:00', temperature_2m: 5, apparent_temperature: 1.2, relative_humidity_2m: 81, precipitation: 0.5,
    weather_code: 61, cloud_cover: 100, pressure_msl: 1013.2, wind_speed_10m: 6.26, wind_direction_10m: 315, wind_gusts_10m: 11.2,
    visibility: 8000, is_day: 1,
  },
};

describe('weatherNowUrl', () => {
  it('asks for the current block at the point, SI units', () => {
    const u = weatherNowUrl([-95.7654, 41.2468]);
    expect(u.startsWith(WEATHER.now.url)).toBe(true);
    expect(u).toContain('latitude=41.247&longitude=-95.765');
    expect(u).toContain('current=temperature_2m,');
    expect(u).toContain('wind_speed_unit=ms');
  });
});

describe('parseWeatherNow', () => {
  it('reads the current values', () => {
    const w = parseWeatherNow(ANSWER)!;
    expect(w.at).toBe(Date.parse('2026-12-17T15:00:00Z'));
    expect(w.lngLat).toEqual([-95.75, 41.25]);
    expect(w.tempC).toBe(5);
    expect(w.windFromDeg).toBe(315);
    expect(w.isDay).toBe(true);
  });
  it('keeps unknown extras as null and normalises the direction', () => {
    const w = parseWeatherNow({ latitude: 1, longitude: 2, current: { time: '2026-12-17T15:00', temperature_2m: -3, wind_speed_10m: 0, wind_direction_10m: 370, is_day: 0 } })!;
    expect(w.feelsC).toBeNull();
    expect(w.gustMps).toBeNull();
    expect(w.windFromDeg).toBe(10);
    expect(w.isDay).toBe(false);
  });
  it('returns null for anything unexpected', () => {
    expect(parseWeatherNow(null)).toBeNull();
    expect(parseWeatherNow({ latitude: 1, longitude: 2 })).toBeNull();
    expect(parseWeatherNow({ latitude: 1, longitude: 2, current: { time: 'x', temperature_2m: 1, wind_speed_10m: 1, wind_direction_10m: 1 } })).toBeNull();
    expect(parseWeatherNow({ latitude: 1, longitude: 2, current: { time: '2026-12-17T15:00', wind_speed_10m: 1, wind_direction_10m: 1 } })).toBeNull();
  });
});

describe('texts', () => {
  it('compass points', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(200)).toBe('SSW');
    expect(compassPoint(359)).toBe('N');
    expect(compassPoint(-90)).toBe('W');
  });
  it('conditions and glyphs', () => {
    expect(conditionText(0)).toBe('Clear');
    expect(conditionText(73)).toBe('Snow');
    expect(conditionText(null)).toBe('Weather');
    expect(conditionGlyph(0, false)).toBe('🌙');
    expect(conditionGlyph(61, true)).toBe('🌧️');
  });
  it('the tile: °F, mph, gusts only when they stand out', () => {
    const w = parseWeatherNow(ANSWER)!;
    expect(tileText(w)).toEqual({ temp: '41°', condition: 'Light rain', wind: 'Wind NW 14 mph, gusts 25' });
    expect(tileText({ ...w, gustMps: 7 }).wind).toBe('Wind NW 14 mph');
    expect(tileText({ ...w, windMps: 0.1 }).wind).toBe('Calm');
  });
  it('the detail rows', () => {
    const rows = Object.fromEntries(detailRows(parseWeatherNow(ANSWER)!));
    expect(rows['Feels like']).toBe('34°F');
    expect(rows['Wind']).toBe('14 mph from the NW (315°)');
    expect(rows['Humidity']).toBe('81%');
    expect(rows['Rain or snow, last hour']).toBe('0.02 in');
    expect(rows['Visibility']).toBe('5.0 mi');
    expect(rows['Pressure']).toBe('29.92 inHg');
  });
});

describe('weatherDue', () => {
  const dist = (a: readonly number[], b: readonly number[]): number => Math.abs(a[0]! - b[0]!) * 100_000;
  it('first time, after the refresh time, or after a long move', () => {
    expect(weatherDue(null, 0, [0, 0], dist)).toBe(true);
    const last = { at: 1_000, lngLat: [0, 0] as [number, number] };
    expect(weatherDue(last, 1_000 + WEATHER.now.refreshMs - 1, [0.1, 0], dist)).toBe(false);
    expect(weatherDue(last, 1_000 + WEATHER.now.refreshMs, [0, 0], dist)).toBe(true);
    expect(weatherDue(last, 2_000, [0.2, 0], dist)).toBe(true);
  });
});
