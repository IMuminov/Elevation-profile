// The weather where the truck is now (Open-Meteo's "current" block): the URL, a parser that never throws, and the texts
// Today's tile and the Weather screen show. Pure: no network, no DOM. Values stay SI (°C, m/s, mm, hPa, m) until shown.
import { WEATHER } from '../config';
import type { LngLat } from '../types';
import { M_PER_MI, displaySpeed, hpaToInHg, mmToIn, toFahrenheit } from '../util/units';

export interface WeatherNow {
  /** The model's time for these values (ms). */
  at: number;
  lngLat: LngLat;
  tempC: number;
  feelsC: number | null;
  humidityPct: number | null;
  precipMm: number | null;
  code: number | null;
  cloudPct: number | null;
  pressureHpa: number | null;
  windMps: number;
  /** Where the wind comes FROM, degrees clockwise from north. */
  windFromDeg: number;
  gustMps: number | null;
  visibilityM: number | null;
  isDay: boolean;
}

export function weatherNowUrl(p: LngLat): string {
  return `${WEATHER.now.url}?latitude=${p[1].toFixed(3)}&longitude=${p[0].toFixed(3)}&current=${WEATHER.now.current}&wind_speed_unit=ms&timezone=GMT`;
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

/** Open-Meteo's answer → the current weather; null when the answer lacks a time, temperature or wind. */
export function parseWeatherNow(json: unknown): WeatherNow | null {
  if (typeof json !== 'object' || json === null) return null;
  const r = json as { latitude?: unknown; longitude?: unknown; current?: unknown };
  const c = r.current;
  const lat = num(r.latitude), lng = num(r.longitude);
  if (typeof c !== 'object' || c === null || lat === null || lng === null) return null;
  const g = (k: string): number | null => num((c as Record<string, unknown>)[k]);
  const t = (c as Record<string, unknown>)['time'];
  const at = typeof t === 'string' ? Date.parse(`${t}Z`) : NaN;
  const tempC = g('temperature_2m'), windMps = g('wind_speed_10m'), dir = g('wind_direction_10m');
  if (!Number.isFinite(at) || tempC === null || windMps === null || dir === null) return null;
  return {
    at, lngLat: [lng, lat], tempC, windMps, windFromDeg: ((dir % 360) + 360) % 360,
    feelsC: g('apparent_temperature'), humidityPct: g('relative_humidity_2m'), precipMm: g('precipitation'),
    code: g('weather_code'), cloudPct: g('cloud_cover'), pressureHpa: g('pressure_msl'), gustMps: g('wind_gusts_10m'),
    visibilityM: g('visibility'), isDay: g('is_day') !== 0,
  };
}

/** WMO weather codes (the ones Open-Meteo uses) in plain words. */
export function conditionText(code: number | null): string {
  if (code === null) return 'Weather';
  if (code === 0) return 'Clear';
  if (code === 1) return 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Cloudy';
  if (code === 45 || code === 48) return code === 48 ? 'Freezing fog' : 'Fog';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code === 61 || code === 80) return 'Light rain';
  if (code === 63 || code === 81) return 'Rain';
  if (code === 65 || code === 82) return 'Heavy rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code === 71 || code === 85) return 'Light snow';
  if (code === 73) return 'Snow';
  if (code === 75 || code === 86) return 'Heavy snow';
  if (code === 77) return 'Snow grains';
  if (code === 95) return 'Thunderstorm';
  if (code === 96 || code === 99) return 'Thunderstorm with hail';
  return 'Weather';
}

/** A one-glyph picture of the condition (night shows a moon for clear skies). */
export function conditionGlyph(code: number | null, isDay: boolean): string {
  if (code === null) return '🌡️';
  if (code <= 1) return isDay ? '☀️' : '🌙';
  if (code === 2) return isDay ? '⛅' : '☁️';
  if (code === 3) return '☁️';
  if (code === 45 || code === 48) return '🌫️';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '🌨️';
  if (code >= 95) return '⛈️';
  return '🌧️';
}

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'] as const;
/** 0° → "N", 200° → "SSW". */
export function compassPoint(deg: number): string {
  return POINTS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16]!;
}

const tempF = toFahrenheit;
const mph = (mps: number): number => displaySpeed(mps, 'imperial') ?? 0;

/** The tile: "41°", "Light rain", "Wind NW 14 mph, gusts 25". */
export function tileText(w: WeatherNow): { temp: string; condition: string; wind: string } {
  const gust = w.gustMps !== null && mph(w.gustMps) >= mph(w.windMps) + 5 ? `, gusts ${mph(w.gustMps)}` : '';
  const wind = mph(w.windMps) === 0 ? 'Calm' : `Wind ${compassPoint(w.windFromDeg)} ${mph(w.windMps)} mph${gust}`;
  return { temp: `${tempF(w.tempC)}°`, condition: conditionText(w.code), wind };
}

/** The Weather screen's rows: [label, value]. Unknown values are left out. */
export function detailRows(w: WeatherNow): [string, string][] {
  const rows: [string, string][] = [];
  if (w.feelsC !== null) rows.push(['Feels like', `${tempF(w.feelsC)}°F`]);
  rows.push(['Wind', mph(w.windMps) === 0 ? 'Calm' : `${mph(w.windMps)} mph from the ${compassPoint(w.windFromDeg)} (${Math.round(w.windFromDeg)}°)`]);
  if (w.gustMps !== null) rows.push(['Gusts', `${mph(w.gustMps)} mph`]);
  if (w.humidityPct !== null) rows.push(['Humidity', `${Math.round(w.humidityPct)}%`]);
  if (w.precipMm !== null) rows.push(['Rain or snow, last hour', w.precipMm === 0 ? 'None' : `${mmToIn(w.precipMm).toFixed(2)} in`]);
  if (w.cloudPct !== null) rows.push(['Clouds', `${Math.round(w.cloudPct)}%`]);
  if (w.visibilityM !== null) rows.push(['Visibility', w.visibilityM >= 16_000 ? '10 mi or more' : `${(w.visibilityM / M_PER_MI).toFixed(1)} mi`]);
  if (w.pressureHpa !== null) rows.push(['Pressure', `${hpaToInHg(w.pressureHpa).toFixed(2)} inHg`]);
  return rows;
}

/** Whether a new reading is due: none yet, older than the refresh time, or the truck moved far. */
export function weatherDue(last: { at: number; lngLat: LngLat } | null, now: number, here: LngLat, distM: (a: LngLat, b: LngLat) => number): boolean {
  if (!last) return true;
  if (now - last.at >= WEATHER.now.refreshMs) return true;
  return distM(last.lngLat, here) > WEATHER.now.moveKm * 1000;
}
