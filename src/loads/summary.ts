// What the load list shows for one load: where it starts, where it ends, how far, and the newest-first order.
import type { Load, Stop } from './api';

export interface Place { city: string; state: string; zip: string | null }

// Words that end a street address ("80 COUNTY RD JERSEY CITY" → the city starts after "RD").
const STREET_END = new Set([
  'ST', 'STREET', 'RD', 'ROAD', 'AVE', 'AV', 'AVENUE', 'BLVD', 'BOULEVARD', 'DR', 'DRIVE', 'LN', 'LANE', 'HWY', 'HIGHWAY', 'PKWY', 'PARKWAY',
  'WAY', 'CT', 'COURT', 'PL', 'PLACE', 'CIR', 'CIRCLE', 'TRL', 'TRAIL', 'RTE', 'ROUTE', 'PIKE', 'TPKE', 'TURNPIKE', 'EXPY', 'EXPWY', 'FWY', 'LOOP', 'PLZ', 'PLAZA',
]);

const titleCase = (s: string): string => s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** "80 COUNTY RD JERSEY CITY, NJ 07097" → { city: 'Jersey City', state: 'NJ', zip: '07097' }; null when no "ST" is found. */
export function placeOf(stop: Stop | null | undefined): Place | null {
  const address = stop?.address?.replace(/\s+/g, ' ').trim();
  if (!address) return null;
  const m = address.match(/^(.*?)[,\s]+([A-Za-z]{2})(?:\s+(\d{5})(?:-\d{4})?)?$/);
  if (!m) return null;
  const head = m[1]!;
  const state = m[2]!.toUpperCase();
  // "Street, City" when the address has a comma; otherwise the words after the last street word
  let city = head.includes(',') ? head.slice(head.lastIndexOf(',') + 1).trim() : '';
  if (!city) {
    const words = head.split(' ');
    let at = -1;
    words.forEach((w, i) => { if (STREET_END.has(w.replace(/[.,]/g, '').toUpperCase())) at = i; });
    city = at >= 0 && at < words.length - 1 ? words.slice(at + 1).join(' ') : head;
  }
  city = city.replace(/^\W+|\W+$/g, '');
  return city ? { city: titleCase(city), state, zip: m[3] ?? stop?.zip ?? null } : null;
}

export const placeName = (p: Place | null): string => (p ? `${p.city}, ${p.state}` : 'Not in the message');

/** The miles the bar shows: the loaded miles when known (what the trip is), else the total. */
export function barMiles(l: Load): number | null {
  const m = l.miles;
  return m?.loaded ?? m?.total ?? null;
}

/**
 * When the load picks up, read from the message's own text ("12-06-2026 asap", "12/08/26 @ 21:00": month first, time optional).
 * Null when the text has no date.
 */
export function pickupTime(l: Load): number | null {
  const m = l.pickup?.when?.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b(?:[^\d]{0,6}(\d{1,2}):(\d{2}))?/);
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Date.UTC(year, month - 1, day, m[4] ? Number(m[4]) : 0, m[5] ? Number(m[5]) : 0);
}

const savedTime = (l: Load): number | null => {
  const t = Date.parse(l.addedAt ?? l.updatedAt ?? '');
  return Number.isNaN(t) ? null : t;
};

/** Newest pickup first. A load whose message has no pickup date sorts by when the bot saved it, after the dated ones. */
export function newestFirst(loads: readonly Load[]): Load[] {
  const rank = (l: Load) => { const p = pickupTime(l); return p != null ? [1, p] : [0, savedTime(l) ?? 0]; };
  return loads.map((l, i) => ({ l, i, r: rank(l) })).sort((a, b) => b.r[0]! - a.r[0]! || b.r[1]! - a.r[1]! || a.i - b.i).map((x) => x.l);
}
