// "Load details" on Today, just above "Needs attention" (owner, 2026-12-25): the exact pickup and drop-off addresses and
// their scheduled times, from the load itself. The times are the load's own, on the clock of each place, and say so.
import type { Load, Stop } from '../loads/api';
import { placeName, placeOf } from '../loads/summary';
import { parseStopWhen, stopInstant, stopZone } from '../loads/time';
import { h } from '../ui/dom';
import { zoneName } from '../util/placeTime';

const clock = (minutes: number): string => {
  const hour = Math.floor(minutes / 60) % 24;
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** "Wed, Dec 9 · 8:00 AM – 2:00 PM EST"; what the load says when it cannot be read as a date. */
export function scheduleText(stop: Stop | null): string {
  const raw = stop?.when?.trim() ?? '';
  const w = parseStopWhen(raw);
  if (!w) return raw || 'Not in the load';
  const dayText = (d: string): string => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${d}T12:00:00Z`));
  const day = dayText(w.date);
  if (w.minutes === null || w.endMinutes === null) {
    const rest = raw.replace(/\b\d{1,2}[-/.]\d{1,2}[-/.](?:\d{4}|\d{2})\b/, '').replace(/^[\s@,·-]+|[\s@,·-]+$/g, '');
    return [day, rest].filter(Boolean).join(' · ');
  }
  const zone = stopZone(stop), at = stopInstant(stop, 'start');
  const times = w.endMinutes === w.minutes && !w.endDate ? clock(w.minutes) : `${clock(w.minutes)} – ${w.endDate ? `${dayText(w.endDate)} ` : ''}${clock(w.endMinutes)}`;
  return `${day} · ${times}${zone && at !== null ? ` ${zoneName(at, zone)}` : ''}`;
}

/** The whole address as the load gives it, with the ZIP when the address leaves it out. */
export function addressText(stop: Stop | null): string {
  const a = stop?.address?.trim() ?? '', zip = stop?.zip ?? '';
  if (!a) return placeOf(stop) ? [placeName(placeOf(stop)), zip].filter(Boolean).join(' ') : 'Not in the load';
  return zip && !a.includes(zip) ? `${a} ${zip}` : a;
}

export const loadDetailsKey = (l: Load | null, next: boolean): string => (l ? JSON.stringify([l.id, next, l.pickup, l.delivery]) : '');

/** `next`: the load is booked, not under way. */
export function loadDetailsView(l: Load, next: boolean): HTMLElement {
  const stop = (kind: string, s: Stop | null): HTMLElement => h('div', { class: 'td-ld-stop' },
    h('dt', null, kind), h('dd', { class: 'td-ld-when' }, scheduleText(s)), h('dd', { class: 'td-ld-address' }, addressText(s)));
  const title = next ? 'Next load details' : 'Load details';
  return h('section', { class: 'td-ld', 'aria-label': title }, h('h2', { class: 'td-ld-title' }, title),
    h('dl', null, stop('Pickup', l.pickup), stop('Drop-off', l.delivery)));
}
