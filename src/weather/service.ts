// Gets the weather for a track (PLAN Part 7.1): sample points → the first source that answers (Open-Meteo recent,
// Open-Meteo archive, IEM airports) → a WeatherField. Cached by source, days and cells.
import type { Step } from '../trip/steps';
import { memoryWeatherCache, safeCache, indexedWeatherCache, type WeatherCache } from './cache';
import { WeatherField } from './field';
import { iemSource } from './iem';
import { openMeteoSource } from './openMeteo';
import { cellKey, samplePoints } from './samplePoints';
import type { WeatherSource } from './types';

const HOUR = 3_600_000;
const day = (ts: number): string => new Date(ts).toISOString().slice(0, 10);

export interface WeatherDeps { sources: readonly WeatherSource[]; cache: WeatherCache; now: () => number }

export const defaultWeatherDeps = (): WeatherDeps => ({
  sources: [openMeteoSource('open-meteo'), openMeteoSource('open-meteo-archive'), iemSource()],
  cache: typeof indexedDB === 'undefined' ? memoryWeatherCache() : safeCache(indexedWeatherCache()),
  now: Date.now,
});

export class WeatherUnavailable extends Error {
  constructor(readonly causes: readonly string[]) { super('The weather could not be loaded.'); this.name = 'WeatherUnavailable'; }
}

/** Weather for the steps' track. Throws WeatherUnavailable when no source answers; the trip works without it. */
export async function loadWeather(steps: readonly Step[], deps: WeatherDeps = defaultWeatherDeps(), signal?: AbortSignal): Promise<WeatherField> {
  const points = samplePoints(steps);
  if (!points.length) return new WeatherField([]);
  const from = Math.min(...steps.map((s) => s.t0)) - HOUR, to = Math.max(...steps.map((s) => s.t1)) + HOUR;
  const final = day(to) < day(deps.now()); // a finished UTC day will not change; today's still may
  const causes: string[] = [];
  for (const src of deps.sources) {
    const key = `${src.name}|${day(from)}|${day(to)}|${points.map(cellKey).join(';')}`;
    try {
      const hit = await deps.cache.get(key);
      if (hit?.length) return new WeatherField(hit);
      const series = await src.hourly(points, from, to, signal);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (series.length) {
        if (final) await deps.cache.put(key, series);
        return new WeatherField(series);
      }
      causes.push(`${src.name}: no data`);
    } catch (e) {
      if (signal?.aborted) throw e;
      causes.push(`${src.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  throw new WeatherUnavailable(causes);
}
