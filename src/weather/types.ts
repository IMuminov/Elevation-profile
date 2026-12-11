// Weather along a recorded trip (PLAN Part 7). Times are Unix ms UTC; coordinates [lng, lat]; SI units (m/s, °C, mm, hPa).
import type { LngLat } from '../types';

/** One reading: an hourly model value (Open-Meteo) or an airport observation (IEM). */
export interface WeatherSample {
  ts: number;
  speedMps: number;
  /** Meteorological: the direction the wind blows FROM, degrees clockwise from north. */
  dirDeg: number;
  gustMps: number | null;
  tempC: number | null;
  /** Rain in the hour before `ts` (mm). */
  precipMm: number | null;
  /** Pressure at the place's own height (hPa). */
  pressureHpa: number | null;
}

/** `phone`: readings the Trip Logger logged live every 15 minutes (Open-Meteo's current values, app 0.3.0+). */
export type WeatherSourceName = 'phone' | 'open-meteo' | 'open-meteo-archive' | 'iem';

/** Readings for one place, oldest first. */
export interface WeatherSeries { lngLat: LngLat; samples: WeatherSample[]; source: WeatherSourceName }

export interface WeatherSource {
  name: WeatherSourceName;
  /** Series for the points (the same order may not hold: each series carries its own place). Rejects when the source is down. */
  hourly(points: readonly LngLat[], fromTs: number, toTs: number, signal?: AbortSignal): Promise<WeatherSeries[]>;
}

/** What the weather is at one place and time, wind as a vector. */
export interface WeatherAt {
  /** Wind vector: where the air goes (east, north) in m/s, at 10 m. */
  u: number; v: number;
  speedMps: number; dirDeg: number;
  gustMps: number | null;
  tempC: number | null; precipMm: number | null; pressureHpa: number | null;
  /** Which source gave it (a combined field mixes the phone's readings with a backfill). */
  source?: WeatherSourceName;
}

/** Weather at any place and time: one source's field, or the phone's live readings with a backfill for the gaps. */
export interface WeatherLookup {
  /** The main source (null with no data at all). */
  readonly source: WeatherSourceName | null;
  at(lng: number, lat: number, ts: number): WeatherAt | null;
}
