// Text for the loads on Money, Today and Trips: money, "Wed 2 PM", route titles and the plain lines of a load. Pure.
import type { Load, Stop } from './api';
import { barMiles, placeName, placeOf } from './summary';
import { parseStopWhen } from './time';

export const money = (n: number): string => '$' + n.toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
/** Whole dollars, no cents; round hundreds shorten: 10500 → "$10.5K", 20000 → "$20K". Everything else is full dollars. */
export function moneyCompact(n: number): string {
  const r = Math.round(n);
  const a = Math.abs(r);
  const sign = r < 0 ? '-' : '';
  if (a >= 1000 && a % 100 === 0) return `${sign}$${a / 1000}K`;
  return `${sign}$${a.toLocaleString('en-US')}`;
}
/** Whole dollars in full, the way lists and heroes read: `$1,487`, `−$212` (a real minus: the sign is never left to the colour). */
export function dollars(n: number): string {
  const r = Math.round(n);
  return `${r < 0 ? '−' : ''}$${Math.abs(r).toLocaleString('en-US')}`;
}
export const miles = (n: number): string => `${Math.round(n).toLocaleString('en-US')} mi`;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Wed 2 PM", "Wed 2:30 PM" or just "Wed" when the message gives no time; '' when it has no date. */
export function stopDayTime(stop: Stop | null, edge: 'start' | 'end'): string {
  const w = parseStopWhen(stop?.when);
  if (!w) return '';
  const [y, m, d] = (edge === 'end' && w.endDate ? w.endDate : w.date).split('-').map(Number) as [number, number, number];
  const day = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
  const t = edge === 'start' ? w.minutes : w.endMinutes;
  if (t === null) return day;
  const h = Math.floor(t / 60) % 24; // 24:00 is midnight
  const min = t % 60;
  return `${day} ${h % 12 || 12}${min ? `:${String(min).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

export const routeTitle = (l: Load): string => `${placeName(placeOf(l.pickup))} → ${placeName(placeOf(l.delivery))}`;

/** The second line of a row: "Wed 2 PM → Fri 8 AM · 535 mi" (whatever parts the message has). */
export function timesLine(l: Load): string {
  const from = stopDayTime(l.pickup, 'start');
  const to = stopDayTime(l.delivery, 'end');
  const mi = barMiles(l);
  return [from || to ? `${from || '?'} → ${to || '?'}` : '', mi != null ? miles(mi) : ''].filter(Boolean).join(' · ');
}

/** "$2.76/mi" from the rate and the load's miles; empty when either is missing. */
export function ratePerMile(l: Load): string {
  const mi = barMiles(l);
  return l.rate != null && mi ? `$${(l.rate / mi).toFixed(2)}/mi` : '';
}

export function savedLabel(iso?: string): string {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}

/** One load as plain lines of text (also used by the tests). */
export function loadLines(l: Load): string[] {
  const stop = (name: string, s: Stop | null) => (s && (s.when || s.address) ? `${name}: ${[s.when, s.address].filter(Boolean).join(' — ')}` : `${name}: not in the message`);
  const m = l.miles ?? { deadhead: null, loaded: null, total: null };
  const milesText = m.total != null
    ? `${m.total} mi${m.loaded != null ? ` (loaded ${m.loaded}${m.deadhead ? `, deadhead ${m.deadhead}` : ''})` : ''}`
    : 'not in the message';
  return [
    stop('Pickup', l.pickup),
    stop('Delivery', l.delivery),
    `Miles: ${milesText}`,
    `Rate: ${l.rate != null ? money(l.rate) : 'not set — reply to the bot with the rate'}`,
    [l.equipment, l.weight, l.commodity].filter(Boolean).join(' · '),
  ].filter(Boolean);
}
