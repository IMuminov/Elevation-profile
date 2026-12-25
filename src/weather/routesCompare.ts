// Weather on each route, side by side (pure): what the Route card and its "Weather on each route" sheet say about each
// route's forecast, and which route has the best weather. Every place is one of the route's 50-mile places at the hour
// the truck is there (src/weather/routePlan.ts), so a hazard counted at more places lasts more miles.
import { formatTempShort } from '../util/units';
import { placeName, worstAhead, type WorstAhead } from './hazardSummary';
import type { Hazard } from './routeForecast';
import type { RouteWeatherRow } from './routeForecastService';

/** How much each hazard counts at one place: what stops a truck or puts it in the ditch counts most. */
export const HAZARD_WEIGHT: Record<Hazard, number> = { ice: 5, storm: 4, snow: 4, wind: 2, fog: 2, 'heavy-rain': 2 };
/** Only a route at least this much better than every other is "Best weather" (about one snowy place). */
export const BEST_MARGIN = 4;
/** Below this share of places with a forecast the route cannot be judged (the trip runs past the forecast). */
export const MIN_COVERED = 0.75;

const WORD: Record<Hazard, string> = { ice: 'black ice', snow: 'snow', storm: 'storms', wind: 'strong wind', fog: 'low visibility', 'heavy-rain': 'heavy rain' };
const ORDER: readonly Hazard[] = ['ice', 'storm', 'snow', 'wind', 'fog', 'heavy-rain'];

export interface RouteWeatherSummary {
  /** The worst on the way, with where and when; null when the way is clear (or unknown). */
  worst: WorstAhead | null;
  /** Places with each hazard. */
  counts: Partial<Record<Hazard, number>>;
  /** Lower is better: each hazard at each place, by HAZARD_WEIGHT. */
  score: number;
  lowC: number | null;
  highC: number | null;
  /** Share of the places with a forecast (0..1). */
  covered: number;
  /** "Snow · Rawlins, WY · Tue 18:00", "Clear the whole way", "No forecast yet". */
  headline: string;
  /** "Snow at 3 places · strong wind at 1 · −4° to 12°" */
  detail: string;
}

/** "Tue 18:00" in the place's own time zone (the device's when unknown). */
export function dayClock(ts: number, tz: string | null): string {
  const f = (zone: string | undefined): string =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)).replace(',', '');
  try { return f(tz ?? undefined); } catch { return f(undefined); }
}

/** `dayClock`, with the date once the weekday alone could mean another week: "Tue 18:00", "Tue, Jan 5, 18:00". */
export function arriveText(ts: number, now: number, tz: string | null): string {
  if (ts - now < 6 * 86_400_000) return dayClock(ts, tz);
  const f = (zone: string | undefined): string =>
    new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts));
  try { return f(tz ?? undefined); } catch { return f(undefined); }
}

export function summarizeWeather(rows: readonly RouteWeatherRow[]): RouteWeatherSummary {
  const known = rows.filter((r) => r.hour);
  const covered = rows.length ? known.length / rows.length : 0;
  const counts: Partial<Record<Hazard, number>> = {};
  let score = 0;
  for (const r of known) for (const h of r.hazards) { counts[h] = (counts[h] ?? 0) + 1; score += HAZARD_WEIGHT[h]; }
  const temps = known.map((r) => r.hour!.tempC).filter((t): t is number => t !== null);
  const lowC = temps.length ? Math.min(...temps) : null;
  const highC = temps.length ? Math.max(...temps) : null;
  const worst = worstAhead(known);
  const range = lowC === null || highC === null ? '' : Math.round(lowC) === Math.round(highC) ? `${formatTempShort(lowC)}` : `${formatTempShort(lowC)} to ${formatTempShort(highC)}`;
  const parts = ORDER.filter((h) => counts[h]).map((h, i) => `${i ? WORD[h] : WORD[h][0]!.toUpperCase() + WORD[h].slice(1)} at ${counts[h]} place${counts[h] === 1 ? '' : 's'}`);
  let headline: string;
  if (!known.length) headline = 'No forecast yet';
  else if (worst) headline = `${worst.title} · ${placeName(worst.row)} · ${dayClock(worst.row.cp.arriveTs, worst.row.timezone)}`;
  else headline = covered < 1 ? 'Clear as far as the forecast goes' : 'Clear the whole way';
  const detail = [parts.join(' · '), range].filter(Boolean).join(' · ');
  return { worst, counts, score, lowC, highC, covered, headline, detail };
}

/** The route with clearly the best weather (index), or null: fewer than two routes, one not judged, or none clearly best. */
export function bestWeather(summaries: readonly RouteWeatherSummary[]): number | null {
  if (summaries.length < 2 || summaries.some((s) => s.covered < MIN_COVERED)) return null;
  const order = summaries.map((s, i) => ({ s: s.score, i })).sort((a, b) => a.s - b.s);
  return order[1]!.s - order[0]!.s >= BEST_MARGIN ? order[0]!.i : null;
}

/** The places to list for a route: the start, the end, every place where the weather changes, and others evenly, at most `max`. */
export function placesToShow(rows: readonly RouteWeatherRow[], max = 9): RouteWeatherRow[] {
  if (rows.length <= max) return [...rows];
  const top = (r: RouteWeatherRow): string => r.hazards.slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0] ?? '';
  const keep = new Set<number>([0, rows.length - 1]);
  for (let i = 1; i < rows.length - 1 && keep.size < max; i++) if (top(rows[i]!) && top(rows[i]!) !== top(rows[i - 1]!)) keep.add(i);
  for (let n = 1; keep.size < max && n < max; n++) keep.add(Math.round((n * (rows.length - 1)) / (max - 1)));
  return [...keep].sort((a, b) => a - b).slice(0, max).map((i) => rows[i]!);
}
