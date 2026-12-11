// Weather at any place and time from a handful of series (pure): linear in time between readings, inverse-distance
// blend of the nearest places, wind averaged as vectors. No reading close enough in time or place → null ("no weather").
import { WEATHER } from '../config';
import { haversine } from '../util/geo';
import { blendUv, fromUv, lerpNullable, toUv } from './vector';
import type { WeatherAt, WeatherLookup, WeatherSample, WeatherSeries, WeatherSourceName } from './types';

/** Readings further apart than this are not bridged (an hour of model data, or ASOS specials, are far closer). */
const MAX_GAP_MS = 3 * 3_600_000;

type Reading = Omit<WeatherAt, 'speedMps' | 'dirDeg'>;

function readingAt(samples: readonly WeatherSample[], ts: number): Reading | null {
  if (!samples.length) return null;
  let hi = samples.findIndex((s) => s.ts >= ts);
  if (hi < 0) hi = samples.length - 1;
  const b = samples[hi]!;
  const a = hi > 0 && b.ts > ts ? samples[hi - 1]! : b;
  const edge = a === b ? Math.abs(b.ts - ts) : Math.min(ts - a.ts, b.ts - ts);
  if (edge > MAX_GAP_MS || (a !== b && b.ts - a.ts > MAX_GAP_MS * 2)) return null;
  const t = a === b || b.ts === a.ts ? 0 : (ts - a.ts) / (b.ts - a.ts);
  const ua = toUv(a.speedMps, a.dirDeg), ub = toUv(b.speedMps, b.dirDeg);
  return {
    u: ua.u + (ub.u - ua.u) * t, v: ua.v + (ub.v - ua.v) * t,
    gustMps: lerpNullable(a.gustMps, b.gustMps, t),
    tempC: lerpNullable(a.tempC, b.tempC, t),
    precipMm: b.precipMm, // the hour that ends at the later reading is the one that contains `ts`
    pressureHpa: lerpNullable(a.pressureHpa, b.pressureHpa, t),
  };
}

export class WeatherField implements WeatherLookup {
  constructor(readonly series: readonly WeatherSeries[]) {}

  get source(): WeatherSourceName | null { return this.series[0]?.source ?? null; }

  at(lng: number, lat: number, ts: number): WeatherAt | null {
    const near = this.series
      .map((s) => ({ s, km: haversine([lng, lat], s.lngLat) / 1000 }))
      .filter((x) => x.km <= WEATHER.blendMaxKm)
      .sort((a, b) => a.km - b.km)
      .slice(0, WEATHER.blendCount);
    const got = near.map((x) => ({ r: readingAt(x.s.samples, ts), w: 1 / Math.max(x.km, 5) ** 2 })).filter((x): x is { r: Reading; w: number } => x.r !== null);
    if (!got.length) return null;
    const uv = blendUv(got.map((g) => ({ u: g.r.u, v: g.r.v, w: g.w })));
    const mean = (pick: (r: Reading) => number | null): number | null => {
      let s = 0, w = 0;
      for (const g of got) { const x = pick(g.r); if (x !== null) { s += x * g.w; w += g.w; } }
      return w > 0 ? s / w : null;
    };
    const source = this.series[0]?.source;
    return { ...uv, ...fromUv(uv.u, uv.v), ...(source ? { source } : {}), gustMps: mean((r) => r.gustMps), tempC: mean((r) => r.tempC), precipMm: mean((r) => r.precipMm), pressureHpa: mean((r) => r.pressureHpa) };
  }
}
