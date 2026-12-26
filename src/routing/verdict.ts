// Head to head, in words (pure): the sentence that says which of two routes to take and what it costs, and the text
// of each factor's row. Uses src/routing/decide.ts for the decision itself.
import { formatDistance, formatDuration, formatElevation, type Units } from '../util/units';
import { compareFactors, duel, type Factor, type FactorCompare, type RouteFacts } from './decide';

const usd = (x: number): string => `$${Math.round(Math.abs(x)).toLocaleString('en-US')}`;

export const FACTOR_LABEL: Record<Factor, string> = {
  weather: 'Weather',
  cost: 'Tolls + fuel',
  time: 'Time',
  miles: 'Distance',
  climb: 'Climb',
};

/** How big a difference is, in words: "$16", "1 h 37 m", "102 mi", "9,000 ft". */
export function amount(f: Factor, diff: number, units: Units): string {
  switch (f) {
    case 'weather':
      return '';
    case 'cost':
      return usd(diff);
    case 'time':
      return formatDuration(diff);
    case 'miles':
      return formatDistance(diff, units);
    case 'climb':
      return formatElevation(diff, units);
  }
}

const join = (xs: string[]): string => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

const worse = (f: Factor, n: string): string =>
  f === 'weather' ? 'worse weather' : f === 'cost' ? `${n} more in tolls and fuel` : f === 'time' ? `arriving ${n} later` : f === 'miles' ? `${n} more` : `${n} more climbing`;
const better = (f: Factor, n: string): string =>
  f === 'weather' ? 'better weather' : f === 'cost' ? `${n} less in tolls and fuel` : f === 'time' ? `arriving ${n} sooner` : f === 'miles' ? `${n} less` : `${n} less climbing`;

/** Why the winner wins: "to miss the snow near Vail, CO (Mon 22:00)", "to save $16 in tolls and fuel". */
function reason(by: Factor, winner: RouteFacts, loser: RouteFacts, diff: number, units: Units): string {
  if (by === 'weather') {
    const w = loser.weather;
    // the winner has it too, only less of it: nothing is missed
    if (!w?.worst || winner.weather?.worst === w.worst) return 'for better weather';
    const where = w.where ? ` near ${w.where}` : '';
    const when = w.when ? ` (${w.when})` : '';
    return `to miss the ${w.worst.toLowerCase()}${where}${when}`;
  }
  const n = amount(by, diff, units);
  if (by === 'cost') return `to save ${n} in tolls and fuel`;
  if (by === 'time') return `to get there ${n} sooner`;
  if (by === 'miles') return `to drive ${n} less`;
  return `to climb ${n} less`;
}

export interface Verdict {
  /** The route to take; null when the two are about the same. */
  take: number | null;
  /** "Take I-40 to miss the snow near Vail, CO (Mon 22:00)." */
  lead: string;
  /** "The catch: 1 h 37 m more driving and 102 mi more." (empty when there is none) */
  cost: string;
  /** "Also: $16 less in tolls and fuel." (empty when there is nothing else) */
  plus: string;
}

/** The sentence over the head-to-head rows. `a` is the best route, `b` the one it is compared with. */
export function verdict(a: RouteFacts, b: RouteFacts, units: Units): Verdict {
  const d = duel(a, b);
  const rows = compareFactors(a, b);
  if (d.winner === null || d.by === null) {
    return { take: null, lead: 'These two are about the same. Either one is a good choice.', cost: '', plus: '' };
  }
  const winSide = d.winner === a.index ? 'a' : 'b';
  const win = winSide === 'a' ? a : b;
  const lose = winSide === 'a' ? b : a;
  const decided = rows.find((r) => r.factor === d.by);
  const lead = d.by === 'banned' ? `Take ${win.title}: trucks are not allowed on ${lose.banned} on the other route.` : `Take ${win.title} ${reason(d.by, win, lose, decided?.diff ?? 0, units)}.`;
  const gives: string[] = [];
  const gets: string[] = [];
  for (const r of rows) {
    if (r.factor === d.by || r.better === null || r.diff === null) continue;
    const n = amount(r.factor, r.diff, units);
    if (r.better === winSide) gets.push(better(r.factor, n));
    else gives.push(worse(r.factor, n));
  }
  return {
    take: win.index,
    lead,
    cost: gives.length ? `The catch: ${join(gives)}.` : '',
    plus: gets.length ? `Also: ${join(gets)}.` : '',
  };
}

export interface CellText {
  main: string;
  sub: string;
}

/** One route's cell in a factor's row. */
export function cellText(r: RouteFacts, f: Factor, units: Units, weatherLoading = false): CellText {
  switch (f) {
    case 'weather': {
      const w = r.weather;
      if (!w) return { main: weatherLoading ? 'Checking…' : 'No forecast', sub: '' };
      if (w.worst) return { main: w.worst, sub: [w.where, w.when].filter(Boolean).join(' · ') };
      return { main: 'Clear', sub: w.covered < 1 ? 'as far as the forecast goes' : 'the whole way' };
    }
    case 'cost':
      return r.cost === null
        ? r.partTolls && r.partTolls.usd > 0
            ? { main: `${usd(r.fuel + r.partTolls.usd)} or more`, sub: `tolls ${usd(r.partTolls.usd)} + ${r.partTolls.unpriced} not priced · fuel ${usd(r.fuel)}` }
            : { main: `${usd(r.fuel)} + tolls`, sub: 'tolls not priced' }
        : { main: usd(r.cost), sub: `tolls ${r.tolls ? usd(r.tolls) : 'none'} · fuel ${usd(r.fuel)}` };
    case 'time':
      return {
        main: r.tripS > 0 ? formatDuration(r.tripS) : '—',
        sub: r.arrive ? `there ${r.arrive}` : '',
      };
    case 'miles':
      return { main: formatDistance(r.meters, units), sub: '' };
    case 'climb':
      return { main: r.climbM === null ? 'Measuring…' : `↑ ${formatElevation(r.climbM, units)}`, sub: '' };
  }
}

/** "+$16", "+1 h 37 m": the difference shown on the side that is worse; empty when the two are about the same. */
export function diffText(c: FactorCompare, side: 'a' | 'b', units: Units): string {
  if (c.better === null || c.better === side || c.diff === null || c.factor === 'weather') return '';
  return `+${amount(c.factor, c.diff, units)}`;
}
