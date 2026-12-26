// The Trip screen's four answers (design C "Four answers", owner 2026-12-20): How much did I make? What did it cost me?
// How long did it take? How did it go? Each answer is compared with the owner's usual trip: the middle of the trips
// before this one (`WORK.ui.usualTrips`). Pure: the screen (`tripScreen.ts`) prints what these give, in the page's
// currency (`cash.ts`). No per-hour figure (owner, 2026-12-18).
import { WORK } from '../config';
import { placeOf } from '../loads/summary';
import { routeTitle } from '../loads/format';
import { usdCents } from '../money/summary';
import type { Trip } from '../work/types';
import { tripZones } from '../work/zones';
import { cash, cashOr } from './cash';
import { fuelEstimated } from './tripCard';
import { approx, galText, numMiles, STATUS_WORD } from './words';

/** The middle value (the mean of the two middle ones for an even count); null for none. */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The closed trips before `t` (by start), newest last: at most `usualTrips − 1`, so with `t` they are "your last N trips". */
export function peersOf(trips: readonly Trip[], t: Trip, n: number = WORK.ui.usualTrips): Trip[] {
  const start = t.startTs ?? Infinity;
  return trips.filter((x) => x.id !== t.id && x.status === 'closed' && x.startTs !== null && x.startTs < start)
    .sort((a, b) => a.startTs! - b.startTs!).slice(-(n - 1));
}

const ordinal = (n: number): string => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

/** "Jersey City → Oak Creek" (the cities only, for the screen's bar); the full route when a city is not known. */
export function shortTitle(t: Trip): string {
  const a = placeOf(t.load.pickup)?.city, b = placeOf(t.load.delivery)?.city;
  return a && b ? `${a} → ${b}` : routeTitle(t.load);
}

const monthDay = (ts: number, zone: string): { m: string; d: string } => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, month: 'short', day: 'numeric' }).formatToParts(ts).map((x) => [x.type, x.value]));
  return { m: p.month ?? '', d: p.day ?? '' };
};

/** "Dec 8 – 9 · 870 mi · Closed": the days, the loaded miles, the status. */
export function tripSubtitle(t: Trip, now: number): string {
  const parts: string[] = [];
  if (t.startTs !== null) {
    const zone = tripZones(t);
    const a = monthDay(t.startTs, zone.from), b = monthDay(Math.min(t.endTs ?? now, Math.max(now, t.startTs)), t.endTs === null ? zone.from : zone.to);
    parts.push(a.m === b.m && a.d === b.d ? `${a.m} ${a.d}` : a.m === b.m ? `${a.m} ${a.d} – ${b.d}` : `${a.m} ${a.d} – ${b.m} ${b.d}`);
  }
  if (t.miles.loaded) parts.push(numMiles(t.miles.loaded));
  parts.push(STATUS_WORD[t.status]);
  return parts.join(' · ');
}

export interface MadeAnswer {
  caption: string; value: string; tone: 'ok' | 'bad' | null; sub: string;
  /** "2nd best of your last 12 trips", or null with too few trips before it. */ rank: string | null;
  /** The dot strip: the other trips' earned and this one's, at 0–1 between the lowest and the highest. */
  strip: { dots: number[]; me: number; lo: string; usual: string; hi: string } | null;
}

export function madeAnswer(t: Trip, trips: readonly Trip[]): MadeAnswer {
  // a trip under way: the fuel burned so far is not the trip's fuel, so the plan's fuel for the miles ahead comes off too
  const under = t.status !== 'closed' && t.status !== 'booked';
  const ahead = under ? t.fuel.aheadUsd ?? null : 0;
  const m = { ...t.money, earnedUsd: t.money.earnedUsd === null ? null : t.money.earnedUsd - (ahead ?? 0) };
  const est = fuelEstimated(t) || under;
  const mi = t.miles.loaded?.v ?? null;
  const epm = m.earnedUsd !== null && mi !== null && mi > 0 ? m.earnedUsd / mi : null;
  const caption = t.status === 'closed' ? 'How much did I make?' : 'How much will I make?';
  const sub = m.grossUsd === null ? 'no rate yet' : `from ${cash(m.grossUsd)} gross${epm === null ? '' : ` · ${approx(est)}${usdCents(epm)} a loaded mile`}${ahead === null ? ' · only the fuel so far is taken off' : ''}${m.tollsKnown === false ? ' · tolls not known yet' : ''}`;
  const base: MadeAnswer = { caption, value: cashOr(m.earnedUsd, est), tone: m.earnedUsd === null ? null : m.earnedUsd < 0 ? 'bad' : 'ok', sub, rank: null, strip: null };
  const others = peersOf(trips, t).map((x) => x.money.earnedUsd).filter((v): v is number => v !== null);
  if (m.earnedUsd === null || others.length < WORK.ui.usualMin) return base;
  const me = m.earnedUsd, all = [...others, me];
  const lo = Math.min(...all), hi = Math.max(...all);
  const at = (v: number): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  const place = all.filter((v) => v > me).length + 1;
  const of = `of your last ${all.length} trips`;
  const rank = place === 1 ? `Best ${of}` : place === all.length ? `Lowest ${of}` : `${ordinal(place)} best ${of}`;
  return { ...base, rank, strip: { dots: others.map(at), me: at(me), lo: cash(lo), usual: `usual ${cash(median(others)!)}`, hi: cash(hi) } };
}

export interface CostPart { id: 'fuel' | 'cut' | 'tolls'; label: string; note: string; value: string; share: number }
export interface CostAnswer { value: string; sub: string; parts: CostPart[]; line: { text: string; tone: 'ok' | 'warn' | 'info' } | null }

/** What the trip cost: fuel, the company's cut and the tolls (gross − these = earned), and fuel against the usual. */
export function costAnswer(t: Trip, trips: readonly Trip[]): CostAnswer {
  const m = t.money, f = t.fuel, est = fuelEstimated(t);
  const gross = m.grossUsd;
  const fuelNote = f.gal === null ? 'not known yet' : `${approx(est)}${galText(f.gal)}${f.mpg === null ? '' : ` · ${f.mpg.toFixed(1)} mpg`}`;
  const raw = [
    { id: 'fuel' as const, label: 'Fuel', note: fuelNote, usd: m.fuelUsd, est },
    { id: 'cut' as const, label: 'Company', note: gross && m.cutUsd !== null ? `${Math.round((m.cutUsd / gross) * 100)} %` : '', usd: m.cutUsd, est: false },
    { id: 'tolls' as const, label: 'Tolls', note: m.tollsUsd ? '' : m.tollsKnown === false ? 'not known yet' : 'none', usd: m.tollsKnown === false && !m.tollsUsd ? null : m.tollsUsd, est: false },
  ];
  const max = Math.max(1, ...raw.map((p) => p.usd ?? 0));
  const parts = raw.map((p) => ({ id: p.id, label: p.label, note: p.note, value: cashOr(p.usd, p.est), share: Math.max(0, (p.usd ?? 0) / max) }));
  const known = raw.filter((p) => p.usd !== null);
  const total = known.reduce((s, p) => s + p.usd!, 0);
  const value = known.length ? cashOr(total, est) : '—';
  const sub = m.fuelUsd === null ? 'fuel not known yet' : gross ? `${Math.round((total / gross) * 100)} % of the gross` : '';
  return { value, sub, parts, line: fuelLine(t, trips) };
}

/** "Fuel was $31 less than usual for 870 miles", from the fuel dollars per loaded mile of the trips before it. */
export function fuelLine(t: Trip, trips: readonly Trip[]): CostAnswer['line'] {
  const mi = t.miles.loaded?.v ?? null, usd = t.money.fuelUsd;
  // only once it is delivered: the fuel so far against the whole trip's miles is always "less than usual"
  if (t.status !== 'closed') return null;
  if (mi === null || mi <= 0 || usd === null) return null;
  const rates = peersOf(trips, t).map((x) => (x.money.fuelUsd !== null && x.miles.loaded && x.miles.loaded.v > 0 ? x.money.fuelUsd / x.miles.loaded.v : null)).filter((v): v is number => v !== null);
  if (rates.length < WORK.ui.usualMin) return null;
  const diff = usd - median(rates)! * mi;
  const miles = `${Math.round(mi).toLocaleString('en-US')} miles`;
  if (Math.abs(diff) < WORK.ui.fuelSameUsd) return { text: `Fuel was about usual for ${miles}.`, tone: 'info' };
  return { text: `Fuel was ${cash(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than usual for ${miles}.`, tone: diff < 0 ? 'ok' : 'warn' };
}
