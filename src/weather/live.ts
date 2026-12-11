// The phone's live weather (app 0.3.0+, PLAN Part 7) with a backfill for the gaps (pure). A place and time near a
// phone reading takes the phone's value (linear in time between two readings, wind as vectors); anywhere else (the
// phone had no signal, the logger is older, the weather setting was off) the backfill field answers.
import { WEATHER } from '../config';
import type { LiveWeather } from '../trip/types';
import { haversine } from '../util/geo';
import { lerpNullable, toUv, fromUv } from './vector';
import type { WeatherAt, WeatherLookup, WeatherSourceName } from './types';

const HOUR_S = 3600;

/** Rain of the reading as mm per hour (the phone stores the amount over its 15-minute interval). */
export function hourlyPrecip(w: LiveWeather): number | null {
  if (w.precipMm === null) return null;
  const s = w.intervalS && w.intervalS > 0 ? w.intervalS : 900;
  return (w.precipMm * HOUR_S) / s;
}

/** Usable readings (wind present), oldest first, one per ts. */
export function liveReadings(rows: readonly LiveWeather[]): LiveWeather[] {
  const by = new Map<number, LiveWeather>();
  for (const r of rows) if (r.windMps !== null && r.windDirDeg !== null) by.set(r.ts, r);
  return [...by.values()].sort((a, b) => a.ts - b.ts);
}

const near = (w: LiveWeather, lng: number, lat: number): boolean => haversine([lng, lat], [w.lng, w.lat]) / 1000 <= WEATHER.live.maxKm;

/** The phone's weather at a place and time, or null when no reading is close enough in time and place. */
export function liveAt(readings: readonly LiveWeather[], lng: number, lat: number, ts: number): WeatherAt | null {
  if (!readings.length) return null;
  let hi = readings.findIndex((r) => r.ts >= ts);
  if (hi < 0) hi = readings.length;
  const before = readings[hi - 1], after = readings[hi];
  const ok = (r: LiveWeather | undefined): r is LiveWeather => r !== undefined && Math.abs(r.ts - ts) <= WEATHER.live.maxGapMs && near(r, lng, lat);
  const a = ok(before) ? before : null, b = ok(after) ? after : null;
  let x: LiveWeather, y: LiveWeather, t: number;
  if (a && b && b.ts > a.ts && b.ts - a.ts <= WEATHER.live.maxGapMs) { x = a; y = b; t = (ts - a.ts) / (b.ts - a.ts); }
  else {
    const one = [a, b].filter((r): r is LiveWeather => r !== null).sort((p, q) => Math.abs(p.ts - ts) - Math.abs(q.ts - ts))[0];
    if (!one || Math.abs(one.ts - ts) > WEATHER.live.reachMs) return null;
    x = y = one; t = 0;
  }
  const ux = toUv(x.windMps ?? 0, x.windDirDeg ?? 0), uy = toUv(y.windMps ?? 0, y.windDirDeg ?? 0);
  const u = ux.u + (uy.u - ux.u) * t, v = ux.v + (uy.v - ux.v) * t;
  return {
    u, v, ...fromUv(u, v),
    gustMps: lerpNullable(x.gustMps, y.gustMps, t),
    tempC: lerpNullable(x.tempC, y.tempC, t),
    precipMm: t < 0.5 ? hourlyPrecip(x) : hourlyPrecip(y),
    pressureHpa: lerpNullable(x.pressureHpa, y.pressureHpa, t),
    source: 'phone',
  };
}

/** Phone readings first, the backfill (may be null: none loaded) elsewhere. */
export function combinedWeather(rows: readonly LiveWeather[], backfill: WeatherLookup | null): WeatherLookup {
  const readings = liveReadings(rows);
  const source: WeatherSourceName | null = readings.length ? 'phone' : backfill?.source ?? null;
  return {
    source,
    at(lng, lat, ts) {
      return liveAt(readings, lng, lat, ts) ?? backfill?.at(lng, lat, ts) ?? null;
    },
  };
}

/**
 * Do the phone's readings cover every one of these moments (so no backfill is needed)? `times` are [lng, lat, ts]
 * samples of the track; an empty track is covered.
 */
export function liveCovers(rows: readonly LiveWeather[], track: ReadonlyArray<readonly [number, number, number]>): boolean {
  const readings = liveReadings(rows);
  if (!readings.length) return track.length === 0;
  return track.every(([lng, lat, ts]) => liveAt(readings, lng, lat, ts) !== null);
}
