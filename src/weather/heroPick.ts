// The Weather screen adapts (pure): what matters most on the way gets the big card at the top. The worst hazard first
// (black ice, storms, snow, wind, fog, heavy rain); with none, the bitter cold, the heat, else the clear sky. The rest
// shrink to small tiles, and the road line keeps a few places: here, where the weather turns, the end.
import { WEATHER } from '../config';
import { bearing } from '../util/geo';
import { displaySpeed } from '../util/units';
import { RANK, worstAhead, type WorstAhead } from './hazardSummary';
import type { Hazard } from './routeForecast';
import type { RouteWeatherRow } from './routeForecastService';

export type HeroKind = 'ice' | 'storm' | 'snow' | 'wind' | 'fog' | 'rain' | 'cold' | 'hot' | 'clear';

export interface Hero {
  kind: HeroKind;
  /** The place it is about (the worst, the coldest, the hottest); null when clear. */
  row: RouteWeatherRow | null;
  worst: WorstAhead | null;
}

const OF: Record<Hazard, HeroKind> = { ice: 'ice', storm: 'storm', snow: 'snow', wind: 'wind', fog: 'fog', 'heavy-rain': 'rain' };
const mph = (mps: number): number => displaySpeed(mps, 'imperial') ?? 0;
const temp = (r: RouteWeatherRow): number | null => r.hour?.tempC ?? null;

/** What takes the big card. */
export function pickHero(rows: readonly RouteWeatherRow[]): Hero {
  const worst = worstAhead(rows);
  if (worst) return { kind: OF[worst.hazard], row: worst.row, worst };
  const k = WEATHER.hero, withT = rows.filter((r) => temp(r) !== null);
  if (withT.length) {
    const cold = withT.reduce((a, b) => (temp(b)! < temp(a)! ? b : a));
    if (temp(cold)! <= k.coldC) return { kind: 'cold', row: cold, worst: null };
    const hot = withT.reduce((a, b) => (temp(b)! > temp(a)! ? b : a));
    if (temp(hot)! >= k.hotC) return { kind: 'hot', row: hot, worst: null };
  }
  return { kind: 'clear', row: null, worst: null };
}

/** The worst hazard of a row, by RANK; null when none. */
export const topHazard = (r: RouteWeatherRow): Hazard | null =>
  r.hazards.length ? r.hazards.reduce((a, b) => (RANK.indexOf(b) < RANK.indexOf(a) ? b : a)) : null;

/** The run of rows with this hazard that holds `at` (the hero's row): where it starts and ends. */
export function spanOf(rows: readonly RouteWeatherRow[], at: RouteWeatherRow, hazard: Hazard): RouteWeatherRow[] {
  const i = rows.indexOf(at);
  if (i < 0) return [at];
  let a = i, b = i;
  while (a > 0 && rows[a - 1]!.hazards.includes(hazard)) a--;
  while (b < rows.length - 1 && rows[b + 1]!.hazards.includes(hazard)) b++;
  return rows.slice(a, b + 1);
}

/** About how much snow (inches) falls over these rows, each about an hour of driving: water × WEATHER.hero.snowRatio. */
export function snowInches(span: readonly RouteWeatherRow[]): number {
  const mm = span.reduce((s, r) => s + (r.hour?.precipMm ?? 0), 0) * WEATHER.hero.snowRatio;
  return Math.round((mm / 25.4) * 2) / 2;
}

/** The road's direction at a row (degrees), from its neighbours; null with a single place. */
export function roadBearingAt(rows: readonly RouteWeatherRow[], at: RouteWeatherRow): number | null {
  const i = rows.indexOf(at);
  if (i < 0 || rows.length < 2) return null;
  const a = rows[Math.max(0, i - 1)]!, b = rows[Math.min(rows.length - 1, i + 1)]!;
  return a === b ? null : bearing(a.cp.lngLat, b.cp.lngLat);
}

/** How cold it feels with the wind (°C; the US weather service's wind chill), or the air itself in warm or still air. */
export function windChillC(tC: number, windMps: number | null): number {
  const kmh = (windMps ?? 0) * 3.6;
  if (tC > 10 || kmh <= 4.8) return tC;
  const v = Math.pow(kmh, 0.16);
  return 13.12 + 0.6215 * tC - 11.37 * v + 0.3965 * tC * v;
}

export type TileKey = 'snow' | 'wind' | 'ice' | 'rain';
export interface Tile { key: TileKey; label: string; level: 0 | 1 | 2; text: string }

const isRainCode = (c: number | null): boolean => c !== null && ((c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95);
const TILE_OF: Partial<Record<HeroKind, TileKey>> = { ice: 'ice', snow: 'snow', wind: 'wind', storm: 'rain', rain: 'rain' };

/** The three small tiles under the big card: the hazards it does not show, each fine, to watch, or bad. */
export function restTiles(kind: HeroKind, rows: readonly RouteWeatherRow[], clock: (r: RouteWeatherRow) => string): Tile[] {
  const live = rows.filter((r) => r.hour);
  if (!live.length) return [];
  const first = (hz: Hazard): RouteWeatherRow | undefined => live.find((r) => r.hazards.includes(hz));
  const when = (r: RouteWeatherRow): string => (r.cp.kind === 'here' ? 'Now' : `From ${clock(r)}`);
  const tile: Record<TileKey, () => Tile> = {
    snow: () => {
      const s = first('snow');
      return { key: 'snow', label: 'Snow', level: s ? 2 : 0, text: s ? when(s) : 'None' };
    },
    wind: () => {
      const g = Math.max(...live.map((r) => r.hour!.gustMps ?? r.hour!.windMps ?? 0));
      const level = g >= WEATHER.route.gustWarnMps ? 2 : g >= WEATHER.hero.gustWatchMps ? 1 : 0;
      return { key: 'wind', label: 'Wind', level, text: level ? `Gusts ${mph(g)}` : mph(g) ? `${mph(g)} mph` : 'Calm' };
    },
    ice: () => {
      const level = Math.max(...live.map((r) => r.ice.level)) as 0 | 1 | 2;
      return { key: 'ice', label: 'Black ice', level, text: level === 2 ? 'Likely' : level === 1 ? 'Watch' : 'None' };
    },
    rain: () => {
      const heavy = first('storm') ?? first('heavy-rain');
      if (heavy) return { key: 'rain', label: 'Rain', level: 2, text: heavy.hazards.includes('storm') ? 'Storms' : 'Heavy' };
      const any = live.find((r) => isRainCode(r.hour!.code));
      return { key: 'rain', label: 'Rain', level: any ? 1 : 0, text: any ? when(any) : 'None' };
    },
  };
  const skip = TILE_OF[kind];
  return (['snow', 'wind', 'ice', 'rain'] as const).filter((k) => k !== skip).slice(0, 3).map((k) => tile[k]());
}

/** A few places for the road line: the first, where the weather turns (a hazard starts or ends), the last; at most `max`. */
export function roadStops(rows: readonly RouteWeatherRow[], max = 5): RouteWeatherRow[] {
  if (rows.length <= max) return [...rows];
  const keep = new Set<number>([0, rows.length - 1]);
  for (let i = 1; i < rows.length - 1 && keep.size < max; i++) {
    if (topHazard(rows[i]!) !== topHazard(rows[i - 1]!)) keep.add(i);
  }
  // room left: spread the others evenly
  for (let n = 1; keep.size < max && n < max; n++) keep.add(Math.round((n * (rows.length - 1)) / (max - 1)));
  return [...keep].sort((a, b) => a - b).slice(0, max).map((i) => rows[i]!);
}

/** The tag on a place in the road line ("Gusts 52", "Black ice"); null when nothing to watch there. */
export function chipOf(r: RouteWeatherRow): { hazard: Hazard; text: string } | null {
  const h = topHazard(r);
  if (!h) return null;
  const g = r.hour?.gustMps ?? r.hour?.windMps ?? null;
  const text = h === 'wind' && g !== null ? `Gusts ${mph(g)}` : { ice: 'Black ice', snow: 'Snow', storm: 'Storms', wind: 'Wind', fog: 'Fog', 'heavy-rain': 'Heavy rain' }[h];
  return { hazard: h, text };
}
