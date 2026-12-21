import { describe, expect, it } from 'vitest';
import { railWeather } from '../../src/live/driveWeather';
import type { WeatherNow } from '../../src/weather/now';

const NOW = 10_000_000;
// made-up readings
const wx = (o: Partial<WeatherNow> = {}): WeatherNow => ({
  at: NOW, lngLat: [-100, 40], tempC: 10, feelsC: null, humidityPct: null, precipMm: 0, code: 0, cloudPct: 0, pressureHpa: null,
  windMps: 4.47, windFromDeg: 270, gustMps: null, visibilityM: 20_000, isDay: true, ...o,
});
const signs = (o: Partial<WeatherNow>, units: 'imperial' | 'metric' = 'imperial') => railWeather(wx(o), NOW, units).signs.map((s) => s.sign);

describe('railWeather', () => {
  it('no reading, or an old one: dashes and no signs', () => {
    expect(railWeather(null, NOW, 'imperial')).toEqual({ temp: '—', wind: '—', windUnit: '', signs: [] });
    expect(railWeather(wx(), NOW + 31 * 60_000, 'imperial').temp).toBe('—');
  });
  it('a calm clear day: the figures and no signs', () => {
    const r = railWeather(wx(), NOW, 'imperial');
    expect(r).toEqual({ temp: '10°', wind: '10', windUnit: 'mph', signs: [] });
    expect(railWeather(wx({ tempC: -3.4 }), NOW, 'metric')).toMatchObject({ temp: '−3°', windUnit: 'km/h' });
  });
  it('snow, strong wind, fog and thunder each show their sign', () => {
    expect(signs({ code: 73, tempC: -1 })).toContain('snow');
    expect(signs({ windMps: 15 })).toEqual(['wind']);
    expect(signs({ code: 45 })).toEqual(['fog']);
    expect(signs({ code: 95 })).toEqual(['storm']);
  });
  it('freezing rain is black ice', () => {
    expect(signs({ code: 66, tempC: -1, precipMm: 1 })).toContain('ice');
  });
  it('very cold air gets the cold sign, cool air does not', () => {
    expect(signs({ tempC: -20 })).toEqual(['cold']);
    expect(signs({ tempC: -10 })).toEqual([]);
  });
  it('worst first, and no more than three', () => {
    const r = signs({ code: 75, tempC: -25, windMps: 20, visibilityM: 300 });
    expect(r).toHaveLength(3);
    expect(r[0]).toBe('snow');
  });
});
