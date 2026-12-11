// The diesel price a fuel cost uses, from the fill-ups logged in the bot. Pure.
// A trip's price is the gallon-weighted average (dollars paid ÷ gallons) of the fill-ups in the 7 days counting back
// from its delivery date and time. With none there: the last 3 fill-ups before that window; before the very first
// fill-up, the first 3 after it. No fill-ups at all: no price.
import { DIESEL_PRICE } from '../config';
import { wallClock, type Fillup } from './fillups';

const DAY = 86_400_000;

export interface PriceBasis {
  /** Dollars per gallon (discounted price, gallon-weighted). */
  pricePerGal: number;
  /** 'window': fill-ups in the days before `atMs`; 'before'/'after': none there, so the nearest ones before/after. */
  method: 'window' | 'before' | 'after';
  count: number;
  gallons: number;
  /** The moment the price is for (delivery, or now) and the oldest / newest fill-up used (epoch ms). */
  atMs: number;
  firstMs: number;
  lastMs: number;
}

/** When a fill-up happened (epoch ms): the instant for "Now", else what was typed on the device's clock. Null when unreadable. */
export function fillupInstant(f: Pick<Fillup, 'when' | 'whenIsNow'>): number | null {
  if (f.whenIsNow) { const t = Date.parse(f.when); return Number.isNaN(t) ? null : t; }
  const w = wallClock(f);
  if (!w) return null;
  const t = new Date(`${w}:00`).getTime(); // no zone: read as the device's local time
  return Number.isNaN(t) ? null : t;
}

interface Dated { f: Fillup; t: number }

function average(list: readonly Dated[], method: PriceBasis['method'], atMs: number): PriceBasis | null {
  const gallons = list.reduce((s, d) => s + d.f.gallons, 0);
  if (!(gallons > 0)) return null;
  const paid = list.reduce((s, d) => s + d.f.gallons * d.f.pricePerGal, 0);
  const ts = list.map((d) => d.t);
  return { pricePerGal: paid / gallons, method, count: list.length, gallons, atMs, firstMs: Math.min(...ts), lastMs: Math.max(...ts) };
}

/** The price for a trip delivered at `atMs` (or for now), from the fill-ups; null when there are none. */
export function dieselPriceAt(fillups: readonly Fillup[], atMs: number, cfg: { windowDays: number; fallbackCount: number } = DIESEL_PRICE): PriceBasis | null {
  const dated: Dated[] = [];
  for (const f of fillups) {
    const t = fillupInstant(f);
    if (t !== null && f.gallons > 0 && f.pricePerGal > 0) dated.push({ f, t });
  }
  dated.sort((a, b) => a.t - b.t);
  const from = atMs - cfg.windowDays * DAY;
  const inWindow = dated.filter((d) => d.t >= from && d.t <= atMs);
  if (inWindow.length) return average(inWindow, 'window', atMs);
  const before = dated.filter((d) => d.t < from);
  if (before.length) return average(before.slice(-cfg.fallbackCount), 'before', atMs);
  return average(dated.slice(0, cfg.fallbackCount), 'after', atMs);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (t: number): string => { const d = new Date(t); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; };
const span = (b: PriceBasis): string => (day(b.firstMs) === day(b.lastMs) ? day(b.firstMs) : `${day(b.firstMs)}–${day(b.lastMs)}`);
const fills = (n: number): string => (n === 1 ? '1 fill-up' : `${n} fill-ups`);

/** "average of 2 fill-ups Dec 3–Dec 9, in the 7 days before delivery" and the like: where the price came from. */
export function basisText(b: PriceBasis, what: 'delivery' | 'today' = 'delivery'): string {
  const days = `${DIESEL_PRICE.windowDays} days before ${what}`;
  if (b.method === 'window') return `${b.count === 1 ? 'fill-up' : `average of ${fills(b.count)}`} ${span(b)}, in the ${days}`;
  return `no fill-up in the ${days}: ${b.count === 1 ? '' : 'average of '}${b.method === 'before' ? 'the last' : 'the first'} ${fills(b.count)}, ${span(b)}`;
}
