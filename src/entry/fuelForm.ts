// The fill-up form's checks: pure. Limits and body mirror the bot's `applyFuelup` (load-board-bot `src/apply.js`).
import type { ENTRY } from '../config';

export interface FuelInput {
  /** The fuel gauge before filling, percent; null: not given. */ gauge: number | null;
  gallons: string; partial: boolean; price: string; tripMiles: string; engineHours: string;
  when: 'now' | { date: string; time: string };
  place: 'here' | { text: string };
}
export type FuelLimits = typeof ENTRY.fuel;
/** The request body of `POST /api/fuelups` (PLAN §7.3). */
export interface FuelupBody {
  id: string; /** Only when given; a bot from before it ignores it. */ gaugePct?: number; gallons: number; partial: boolean; pricePerGal: number; odometer: number | null; engineMinutes: number | null;
  when: string | null; /** With "now": the moment Save was pressed, so one sent later from offline keeps its time; an older bot ignores it. */ at?: string;
  place: { text: string } | { lat: number; lng: number; label?: string };
}
export type FuelErrors = Partial<Record<keyof FuelInput, string>>;
/** What the form can say before the place is known (`'here'` is resolved when saving). */
export interface FuelFields { gaugePct: number | null; gallons: number; partial: boolean; pricePerGal: number; odometer: number | null; engineMinutes: number | null; when: string | null; place: 'here' | { text: string } }

/** A plain decimal ("112.4", "1,234.5", ".5"), or null. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Engine hours as the dash shows them -> whole minutes, or null. "12:34", or digits where the last two are the minutes
 *  ("34" = 0:34, "1234" = 12:34). Same rule as the bot's `parseEngineTime`. */
export function parseEngineHours(text: string): number | null {
  const t = text.trim();
  const m = /^(\d{1,3})\s*[:;]\s*(\d{2})$/.exec(t) ?? /^(\d{0,3})(\d{2})$/.exec(t);
  if (!m) return null;
  const h = Number(m[1] || 0), min = Number(m[2]);
  return min < 60 ? h * 60 + min : null;
}

const round = (n: number, d: number): number => Math.round(n * 10 ** d) / 10 ** d;
const pad = (n: number): string => String(n).padStart(2, '0');
/** "YYYY-MM-DDTHH:MM" of a Date on the device's clock. */
export const wallOf = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function checkFuel(i: FuelInput, limits: FuelLimits, now: Date = new Date()): { ok: true; fields: FuelFields } | { ok: false; errors: FuelErrors } {
  const errors: FuelErrors = {};
  const g = parseNumber(i.gallons);
  if (g === null || !(g > 0) || g > limits.maxGallons) errors.gallons = `Gallons: a number like 112.4 (up to ${limits.maxGallons})`;
  const p = parseNumber(i.price);
  if (p === null || p < limits.minPrice || p > limits.maxPrice) errors.price = 'Price: dollars per gallon, like 3.459';
  let odometer: number | null = null;
  if (i.tripMiles.trim()) {
    const m = parseNumber(i.tripMiles);
    if (m === null || !(m > 0)) errors.tripMiles = 'Trip miles: a number like 470.3, or leave it empty';
    else if (m > limits.maxTripMiles) errors.tripMiles = 'Trip miles: that is more than one tank goes. Use the trip counter, not the total odometer';
    else odometer = round(m, 1);
  }
  let engineMinutes: number | null = null;
  if (i.engineHours.trim()) {
    const e = parseEngineHours(i.engineHours);
    if (e === null || e > limits.maxEngineMinutes) errors.engineHours = 'Engine hours: like 12:34, or leave it empty';
    else engineMinutes = e;
  }
  let when: string | null = null;
  if (i.when !== 'now') {
    const { date, time } = i.when;
    const wall = `${date}T${time}`;
    const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(wall) ? new Date(`${wall}:00`) : null;
    if (!d || Number.isNaN(d.getTime()) || wallOf(d) !== wall) errors.when = 'When: pick a date and a time';
    else if (d.getTime() > now.getTime() + limits.futureSlackMs) errors.when = 'When: that time has not happened yet';
    else when = wall;
  }
  if (i.place !== 'here' && !i.place.text.trim()) errors.place = 'Where: a city or ZIP, or choose Here';
  if (Object.keys(errors).length || g === null || p === null) return { ok: false, errors };
  return { ok: true, fields: { gaugePct: i.gauge, gallons: round(g, 3), partial: i.partial, pricePerGal: round(p, 4), odometer, engineMinutes, when, place: i.place === 'here' ? 'here' : { text: i.place.text.trim() } } };
}

/** Puts the id and the resolved place on the checked fields. */
export function fuelBody(id: string, f: FuelFields, place: FuelupBody['place'], at?: string): FuelupBody {
  return { id, ...(f.gaugePct !== null ? { gaugePct: f.gaugePct } : {}), gallons: f.gallons, partial: f.partial, pricePerGal: f.pricePerGal, odometer: f.odometer, engineMinutes: f.engineMinutes, when: f.when, ...(f.when === null && at ? { at } : {}), place };
}

/** "Total $388.80" for the live line, or '' while the two numbers are not usable. */
export function totalLine(gallons: string, price: string): string {
  const g = parseNumber(gallons), p = parseNumber(price);
  return g !== null && p !== null && g > 0 && p > 0 ? `Total $${(Math.round(g * p * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';
}
