// What the load list shows for one load: where it starts, where it ends, how far.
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
  if (stop?.city && stop.state) return { city: stop.city, state: stop.state.toUpperCase(), zip: stop.zip ?? null }; // read by the bot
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

/** The miles the truck drives for a load: loaded + deadhead (the message's total, else the two added); null when unknown.
 *  What the per-mile costs (the carrier's truck mileage, the maintenance reserve) are charged on. */
export function truckMilesOf(l: Load): number | null {
  const m = l.miles;
  if (typeof m?.total === 'number') return m.total;
  if (typeof m?.loaded === 'number') return m.loaded + (m.deadhead ?? 0);
  return null;
}
