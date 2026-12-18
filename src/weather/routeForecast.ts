// The forecast along the route (pure): Open-Meteo's hourly forecast for many places in one call, the hour at which the
// truck is at each place, warnings a truck driver cares about (snow, ice, storms, strong gusts, fog), and the words.
import { WEATHER } from '../config';
import type { LngLat } from '../types';
import { M_PER_MI, displaySpeed, formatTempShort } from '../util/units';
import { compassPoint, conditionText } from './now';
import { cellCentre, cellKey } from './samplePoints';

export interface ForecastHour {
  ts: number;
  tempC: number | null;
  /** Chance of rain or snow (%). */
  precipPct: number | null;
  /** Rain or snow in the hour before `ts` (mm). */
  precipMm: number | null;
  code: number | null;
  windMps: number | null;
  windFromDeg: number | null;
  gustMps: number | null;
  visibilityM: number | null;
  isDay: boolean;
  /** Dew point (°C), the model's ground-surface temperature (°C, stands in for the road's), cloud cover (%). */
  dewC: number | null;
  surfaceC: number | null;
  cloudPct: number | null;
}

/** One place's forecast: hours oldest first, and its time zone (IANA) for the arrival times. */
export interface ForecastSeries { cell: string; timezone: string | null; hours: ForecastHour[] }

/** The grid cell a route place is asked as (the forecast never sees the exact route). */
export const forecastCell = (p: LngLat): LngLat => cellCentre(p[0], p[1]);

/** One call for these cells, hours from the one before now to `hours` ahead; times in Unix seconds, zone per place. */
export function routeForecastUrl(cells: readonly LngLat[], hours: number): string {
  const lat = cells.map((c) => c[1].toFixed(3)).join(','), lng = cells.map((c) => c[0].toFixed(3)).join(',');
  const n = Math.min(Math.max(Math.ceil(hours), 1), WEATHER.route.maxForecastHours);
  return `${WEATHER.route.url}?latitude=${lat}&longitude=${lng}&hourly=${WEATHER.route.hourly}&wind_speed_unit=ms&timezone=auto&timeformat=unixtime&past_hours=1&forecast_hours=${n}`;
}

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

function parseOne(o: unknown, cell: string): ForecastSeries | null {
  if (typeof o !== 'object' || o === null) return null;
  const r = o as { timezone?: unknown; hourly?: unknown };
  if (typeof r.hourly !== 'object' || r.hourly === null) return null;
  const hr = r.hourly as Record<string, unknown>;
  const col = (k: string): unknown[] => arr(hr[k]);
  const time = col('time'), temp = col('temperature_2m'), pct = col('precipitation_probability'), mm = col('precipitation');
  const code = col('weather_code'), wind = col('wind_speed_10m'), dir = col('wind_direction_10m'), gust = col('wind_gusts_10m');
  const vis = col('visibility'), day = col('is_day'), dew = col('dew_point_2m'), surf = col('soil_temperature_0cm'), cloud = col('cloud_cover');
  const hours: ForecastHour[] = [];
  time.forEach((t, i) => {
    const s = num(t);
    if (s === null) return;
    hours.push({
      ts: s * 1000, tempC: num(temp[i]), precipPct: num(pct[i]), precipMm: num(mm[i]), code: num(code[i]),
      windMps: num(wind[i]), windFromDeg: num(dir[i]), gustMps: num(gust[i]), visibilityM: num(vis[i]), isDay: num(day[i]) !== 0,
      dewC: num(dew[i]), surfaceC: num(surf[i]), cloudPct: num(cloud[i]),
    });
  });
  return hours.length ? { cell, timezone: typeof r.timezone === 'string' && r.timezone ? r.timezone : null, hours } : null;
}

/** The answer (an array for several places, one object for one) → a series per asked cell, in the asked order. */
export function parseRouteForecast(json: unknown, cells: readonly LngLat[]): Map<string, ForecastSeries> {
  const list = Array.isArray(json) ? json : [json];
  const out = new Map<string, ForecastSeries>();
  cells.forEach((c, i) => {
    const s = parseOne(list[i], cellKey(c));
    if (s) out.set(s.cell, s);
  });
  return out;
}

/** The forecast hour nearest `ts`; null when the forecast does not reach that time. */
export function hourAt(s: ForecastSeries, ts: number): ForecastHour | null {
  let best: ForecastHour | null = null;
  for (const x of s.hours) if (!best || Math.abs(x.ts - ts) < Math.abs(best.ts - ts)) best = x;
  return best && Math.abs(best.ts - ts) <= WEATHER.route.hourReachMs ? best : null;
}

export type Hazard = 'snow' | 'ice' | 'storm' | 'heavy-rain' | 'wind' | 'fog';

const isSnow = (c: number): boolean => (c >= 71 && c <= 77) || c === 85 || c === 86;
const isRain = (c: number): boolean => (c >= 51 && c <= 67) || (c >= 80 && c <= 82);

/** What to watch out for in this hour, worst first. `iceHigh`: the black-ice estimate (src/weather/blackIce.ts) says high. */
export function hazardsOf(x: ForecastHour, iceHigh = false): Hazard[] {
  const r = WEATHER.route, c = x.code, out: Hazard[] = [];
  if (iceHigh || (c !== null && (c === 56 || c === 57 || c === 66 || c === 67 || (isRain(c) && x.tempC !== null && x.tempC <= r.iceTempC)))) out.push('ice');
  if (c !== null && isSnow(c)) out.push('snow');
  if (c !== null && c >= 95) out.push('storm');
  if ((x.gustMps ?? 0) >= r.gustWarnMps || (x.windMps ?? 0) >= r.windWarnMps) out.push('wind');
  if ((c === 45 || c === 48) || (x.visibilityM !== null && x.visibilityM < r.visibilityWarnM)) out.push('fog');
  if (c === 65 || c === 82) out.push('heavy-rain');
  return out;
}

export const HAZARD_TEXT: Record<Hazard, string> = {
  ice: 'Black ice likely', snow: 'Snow', storm: 'Thunderstorms', wind: 'Strong wind', fog: 'Low visibility', 'heavy-rain': 'Heavy rain',
};

const mph = (mps: number): number => displaySpeed(mps, 'imperial') ?? 0;

/** "Snow · 80%", "Clear"; the chance of rain or snow only when there is one worth saying (20 % or more). */
export function skyText(x: ForecastHour): string {
  const pct = x.precipPct !== null && x.precipPct >= 20 ? ` · ${Math.round(x.precipPct)}%` : '';
  return `${conditionText(x.code)}${pct}`;
}

/** "NW 14 mph, gusts 27" (gusts when 5 mph over the wind), "Calm"; '' when unknown. */
export function windText(x: ForecastHour): string {
  if (x.windMps === null) return '';
  const w = mph(x.windMps);
  if (w === 0) return 'Calm';
  const gust = x.gustMps !== null && mph(x.gustMps) >= w + 5 ? `, gusts ${mph(x.gustMps)}` : '';
  return `${x.windFromDeg === null ? '' : `${compassPoint(x.windFromDeg)} `}${w} mph${gust}`;
}

export const tempText = (x: ForecastHour): string => (x.tempC === null ? '—' : formatTempShort(x.tempC));

export const milesText = (m: number): string => `${Math.round(m / M_PER_MI).toLocaleString('en-US')} mi`;

function parts(ts: number, tz: string | undefined): { day: string; date: string; time: string; zone: string } {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' });
  const p = Object.fromEntries(f.formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  return { day: p['weekday'] ?? '', date: `${p['month']}/${p['day']}`, time: `${p['hour']}:${p['minute']}`, zone: p['timeZoneName'] ?? '' };
}

/**
 * The arrival on the 24-hour clock in the place's own time zone, with its zone ("14:40 CST"), and the day when it is not
 * today there ("Sat 06:10 MST"). An unknown zone: the device's time.
 */
export function arrivalText(ts: number, now: number, tz: string | null): string {
  let a: ReturnType<typeof parts>, n: ReturnType<typeof parts>;
  try { a = parts(ts, tz ?? undefined); n = parts(now, tz ?? undefined); } catch { a = parts(ts, undefined); n = parts(now, undefined); }
  return `${a.date === n.date ? '' : `${a.day} `}${a.time} ${a.zone}`.trim();
}

/** "in 3 h 20 min", "in 2 days 4 h", "now". */
export function inText(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 5) return 'now';
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 24) return `in ${h} h${m ? ` ${m} min` : ''}`;
  const d = Math.floor(h / 24), hh = h % 24;
  return `in ${d} day${d > 1 ? 's' : ''}${hh ? ` ${hh} h` : ''}`;
}
