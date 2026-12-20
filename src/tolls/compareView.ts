// What the Map's Route card prints for each route: its name, miles and time, what it costs (fuel + tolls) and the
// difference from the route now selected. Pure: the card (src/ui/routeCard.ts) only draws it.
import { formatDistance, formatDuration, type Units } from '../util/units';
import type { CandidateRow, Ranking } from './rank';

const usd = (x: number): string => `$${Math.round(Math.abs(x)).toLocaleString('en-US')}`;

/** "Estimated tolls" in words, never $0 for something that could not be priced. */
export function tollText(r: CandidateRow): string {
  const t = tollTextExact(r);
  return r.estimated && /^\$/.test(t) ? `≈ ${t}` : t;
}

function tollTextExact(r: CandidateRow): string {
  switch (r.tollKind) {
    case 'priced':
      return usd(r.tolls);
    case 'range':
      return `≈ ${usd(r.tolls)}–${usd(r.tollsMax)} (price varies)`;
    case 'prohibited':
      return 'Trucks not allowed on part of this route';
    case 'partial':
      return `${usd(r.tolls)} + ${r.unpriced} unpriced`;
    case 'free':
      return 'No tolls';
    case 'free-unverified':
      return 'No tolls reported (not verified)';
    default:
      return 'Toll data unavailable';
  }
}

/** The tolls in a few characters, for a figure: "$191", "≈ $191", "$40–$62", "$120+", "None", "—". */
export function tollShort(r: CandidateRow): string {
  switch (r.tollKind) {
    case 'priced':
      return `${r.estimated ? '≈ ' : ''}${usd(r.tolls)}`;
    case 'range':
      return `${usd(r.tolls)}–${usd(r.tollsMax)}`;
    case 'partial':
      return `${usd(r.tolls)}+`;
    case 'free':
    case 'free-unverified':
      return 'None';
    case 'prohibited':
      return 'No trucks';
    default:
      return '—';
  }
}

/** Fuel + tolls in a few characters; a route with an unpriced toll costs "at least" what is known. */
export function totalShort(r: CandidateRow): string {
  if (r.trip != null) return usd(r.trip);
  if (r.tollKind === 'range') return `${usd(r.fuel + r.tolls)}–${usd(r.fuel + r.tollsMax)}`;
  return `${usd(r.fuel + r.tolls)}+`;
}

export type Tone = 'ok' | 'bad' | 'muted';

export interface CompareRow {
  index: number;
  selected: boolean;
  /** "I-80, I-76", "Avoids tolls", or "Route 2". */
  title: string;
  /** "Cheapest", "Fastest", "No tolls", "Best weather". */
  badges: string[];
  /** "799 mi · 13 h 09 m" */
  facts: string;
  /** "Fuel $392 · Tolls $191" */
  parts: string;
  total: string;
  /** Against the selected route: "$22 less", "$22 more"; null for the selected route or when not known. */
  money: { text: string; tone: Tone } | null;
  /** Against the selected route: "36 min longer", "12 min shorter"; null for the selected route. */
  time: { text: string; tone: Tone } | null;
}

const mins = (hours: number): string => {
  const m = Math.round(Math.abs(hours) * 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
};

export function routeTitle(r: CandidateRow): string {
  const s = r.route.summary?.trim();
  if (s) return r.route.candidate === 'avoid-tolls' ? `${s} · avoids tolls` : s;
  return r.route.candidate === 'avoid-tolls' ? 'Avoids tolls' : `Route ${r.index + 1}`;
}

/** One row per route, in the router's order, each compared with the selected one. */
export function compareRows(rk: Ranking, selected: number, units: Units, bestWeather: number | null = null): CompareRow[] {
  const many = rk.rows.length > 1;
  const durations = rk.rows.map((r) => r.route.duration).filter((d) => d > 0);
  const fastest = many && durations.length === rk.rows.length ? Math.min(...durations) : null;
  let fastestGiven = false;
  return rk.rows.map((r) => {
    const badges: string[] = [];
    if (rk.best === r.index) badges.push('Cheapest');
    if (fastest !== null && r.route.duration === fastest && !fastestGiven) {
      fastestGiven = true;
      badges.push('Fastest');
    }
    if (many && r.tollKind === 'free') badges.push('No tolls');
    if (many && bestWeather === r.index) badges.push('Best weather');
    const isSel = r.index === selected;
    let money: CompareRow['money'] = null;
    if (!isSel && r.savings != null) {
      if (Math.abs(r.savings) < 0.5) money = { text: 'Same cost', tone: 'muted' };
      else money = r.savings > 0 ? { text: `${usd(r.savings)} less`, tone: 'ok' } : { text: `${usd(r.savings)} more`, tone: 'bad' };
    }
    else if (!isSel && r.savingsBound != null && Math.abs(r.savingsBound) >= 0.5) {
      money = r.savingsBound > 0 ? { text: `at least ${usd(r.savingsBound)} less`, tone: 'ok' } : { text: `at least ${usd(r.savingsBound)} more`, tone: 'bad' };
    }
    let time: CompareRow['time'] = null;
    if (!isSel && r.route.duration > 0) {
      if (Math.abs(r.extraHours) * 60 < 0.5) time = { text: 'Same time', tone: 'muted' };
      else time = r.extraHours > 0 ? { text: `${mins(r.extraHours)} longer`, tone: 'bad' } : { text: `${mins(r.extraHours)} shorter`, tone: 'ok' };
    }
    const fuel = `Fuel ${usd(r.fuel)}`;
    return {
      index: r.index,
      selected: isSel,
      title: routeTitle(r),
      badges,
      facts: `${formatDistance(r.route.distance, units)} · ${r.route.duration > 0 ? formatDuration(r.route.duration) : '—'}`,
      parts: r.tollKind === 'unknown' ? fuel : `${fuel} · Tolls ${tollShort(r).replace('None', 'none')}`,
      total: totalShort(r),
      money,
      time,
    };
  });
}
