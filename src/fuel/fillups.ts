// Diesel fill-ups the owner logged in the bot (its "Fill up" button): parsing what the bot returns, ordering, and the
// plain text shown on Trips → Fill-ups. Pure. Money is dollars; `odometer` is the dash TRIP
// counter read at the fill-up and then reset: miles driven since the previous fill-up (not the truck's total), as entered.
import { FILLUPS, WORK } from '../config';
import { wallToEpoch } from '../loads/time';
import { localTimes, zoneAt, zoneOr } from '../util/placeTime';

export interface FillupPlace { lat: number | null; lng: number | null; label: string | null }
export interface Fillup {
  id: string;
  gallons: number;
  /** Discounted price per gallon. */
  pricePerGal: number;
  totalUsd: number;
  /** The pump (retail) price per gallon, when known (receipts); the discounted price above is what was paid. */
  retailPerGal: number | null;
  /** The receipt number, when known. */
  receiptNo: string | null;
  /** Dash trip miles since the previous fill-up (the counter is reset at every fill-up); not the truck's total. */
  odometer: number | null;
  /** Dash TRIP engine hours since the previous fill-up, in minutes (reset at every fill-up, like the trip miles). */
  engineMinutes?: number | null;
  /** The zone where it was filled (IANA, saved by the bot from its place): its time and day are on that clock. */
  tz?: string | null;
  /** The tank was not filled up (typed "partial" in the bot, or listed in TRIP.link.partialFillIds). */
  partial?: boolean;
  /** The dash fuel gauge just before filling, percent of E to F (0 = E, 100 = F); absent when not given. */
  gaugePct?: number;
  /** The bot's moment: an ISO instant when the person tapped Now, else what they typed ("2026-12-08" or "2026-12-08T15:45", no zone). */
  when: string;
  whenIsNow: boolean;
  location: FillupPlace;
  addedAt: string;
  /** The pay settlement whose billed figures this fill-up carries (they supersede what was typed: src/money/settled.ts). */
  settlement?: string;
  /** Which of its transactions (the bot's `txKey`), so a billed one matched a day off is not added again. */ settlementTx?: string;
  /** The total that was typed before the settlement replaced it. */
  typedTotalUsd?: number;
  /** Entered in the app and not yet sent to the bot (src/sync/). */
  pending?: true;
}

const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** True for a zone name this browser knows. */
export function validZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
const text = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The bot's `fuelups` -> clean records, newest first. Anything that is not a valid record is dropped. */
export function parseFillups(raw: unknown): Fillup[] {
  if (!Array.isArray(raw)) return [];
  const out: Fillup[] = [];
  for (const r of raw as unknown[]) {
    if (!isObj(r)) continue;
    const id = text(r.id);
    const when = text(r.when);
    if (!id || !when || !num(r.gallons) || !(r.gallons > 0) || !num(r.pricePerGal) || !(r.pricePerGal >= 0)) continue;
    const loc = isObj(r.location) ? r.location : {};
    const geo = num(loc.lat) && num(loc.lng);
    out.push({
      id, gallons: r.gallons, pricePerGal: r.pricePerGal,
      totalUsd: num(r.totalUsd) ? r.totalUsd : Math.round(r.gallons * r.pricePerGal * 100) / 100,
      retailPerGal: num(r.retailPerGal) && r.retailPerGal > 0 ? r.retailPerGal : null,
      receiptNo: text(r.receiptNo),
      odometer: num(r.odometer) ? r.odometer : null,
      engineMinutes: num(r.engineMinutes) && r.engineMinutes >= 0 ? r.engineMinutes : null,
      tz: validZone(r.tz) ? r.tz : null,
      ...(r.partial === true ? { partial: true } : {}),
      ...(num(r.gaugePct) && r.gaugePct >= 0 && r.gaugePct <= 100 ? { gaugePct: r.gaugePct } : {}),
      when, whenIsNow: r.whenIsNow === true,
      location: { lat: geo ? (loc.lat as number) : null, lng: geo ? (loc.lng as number) : null, label: text(loc.label) },
      addedAt: text(r.addedAt) ?? '',
      ...(text(r.settlement) ? { settlement: text(r.settlement)! } : {}), ...(text(r.settlementTx) ? { settlementTx: text(r.settlementTx)! } : {}),
      ...(num(r.typedTotalUsd) ? { typedTotalUsd: r.typedTotalUsd } : {}),
      ...(r.pending === true ? { pending: true as const } : {}),
    });
  }
  return out.sort(byNewest);
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** "YYYY-MM-DDTHH:MM" of an instant on the clock of `tz` (this device's when null or unknown). */
export function clockIn(d: Date, tz: string | null | undefined): string {
  if (validZone(tz)) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      .formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}T${p.hour === '24' ? '00' : p.hour}:${p.minute}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "YYYY-MM-DDTHH:MM" on the clock where it was filled ("00:00" for a date alone); null when unreadable. A Now
 *  fill-up is read in its own zone (`tz`), else on this device's clock. */
export function wallClock(f: Pick<Fillup, 'when' | 'whenIsNow' | 'tz'>): string | null {
  if (f.whenIsNow) {
    const d = new Date(f.when);
    return Number.isNaN(d.getTime()) ? null : clockIn(d, f.tz);
  }
  const m = f.when.match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/);
  return m ? `${m[1]}T${m[2] ?? '00:00'}` : null;
}

const byNewest = (a: Fillup, b: Fillup): number => (wallClock(b) ?? '').localeCompare(wallClock(a) ?? '') || b.addedAt.localeCompare(a.addedAt);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type Shown = Pick<Fillup, 'when' | 'whenIsNow' | 'tz'> & Partial<Pick<Fillup, 'location'>>;

/** The zone where it was filled: as saved, else from its point on the map. */
const pumpZone = (f: Partial<Pick<Fillup, 'tz' | 'location'>>): string | null =>
  validZone(f.tz) ? f.tz : zoneAt(f.location?.lng, f.location?.lat);

/** The clock a fill-up is shown on with local times on: where it was filled; else `other`. */
export const fillupZone = <T extends string | null>(f: Pick<Fillup, 'tz' | 'location'> | undefined, other: T): string | T =>
  zoneOr(f ? pumpZone(f) : null, other);

/** What is shown: the clock at the pump with local times on, else that moment on Eastern time. A date alone, or a typed
 *  time whose place is not known, stays as it was typed. */
function shownClock(f: Shown, timeGiven: boolean): string | null {
  const w = wallClock(f);
  if (!w || !timeGiven) return w;
  const pump = pumpZone(f);
  if (f.whenIsNow) return clockIn(new Date(f.when), localTimes() ? pump ?? WORK.weekZone : WORK.weekZone);
  if (localTimes() || !pump) return w;
  return clockIn(new Date(wallToEpoch(w.slice(0, 10), Number(w.slice(11, 13)) * 60 + Number(w.slice(14, 16)), pump)), WORK.weekZone);
}

/** "Dec 8 · 3:45 PM"; "Dec 8" when only a date was given; the year is added for another year than `now`'s. */
export function whenLabel(f: Shown, now: Date = new Date()): string {
  const timeGiven = f.whenIsNow || /T\d{2}:\d{2}/.test(f.when);
  const w = shownClock(f, timeGiven);
  if (!w) return 'Date unknown';
  const [y, mo, d] = w.slice(0, 10).split('-').map(Number) as [number, number, number];
  const day = `${MONTHS[mo - 1]} ${d}${y === now.getFullYear() ? '' : `, ${y}`}`;
  if (!timeGiven) return day;
  const h = Number(w.slice(11, 13));
  return `${day} · ${h % 12 || 12}:${w.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`;
}

export const placeText = (p: FillupPlace): string =>
  p.label ?? (p.lat !== null && p.lng !== null ? `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}` : 'Location not set');

/** A Google Maps link for the saved coordinates, or null when there are none. */
export const mapsUrl = (p: FillupPlace): string | null => (p.lat !== null && p.lng !== null ? `${FILLUPS.mapsQueryUrl}${p.lat},${p.lng}` : null);

export const usd = (n: number): string => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pricePerGal = (n: number): string => '$' + n.toFixed(2);
const trim = (n: number): string => String(Math.round(n * 10) / 10);

/** What the discount saved against the pump price, in dollars (to the cent); null without a pump price above the paid price. */
export function savingsUsd(f: Pick<Fillup, 'gallons' | 'pricePerGal' | 'retailPerGal'>): number | null {
  if (f.retailPerGal === null || f.retailPerGal <= f.pricePerGal) return null;
  return (Math.round(f.gallons * f.retailPerGal * 100) - Math.round(f.gallons * f.pricePerGal * 100)) / 100;
}

/** "Pump $5.05/gal · saved $114.00 · receipt #5550001" (whatever parts are known); '' when none. */
export function receiptLine(f: Fillup): string {
  const saved = savingsUsd(f);
  return [f.retailPerGal !== null ? `Pump ${pricePerGal(f.retailPerGal)}/gal` : '', saved !== null ? `saved ${usd(saved)}` : '', f.receiptNo ? `receipt #${f.receiptNo}` : ''].filter(Boolean).join(' · ');
}

/** Whole minutes -> "16:20". */
export const engineClock = (min: number): string => `${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;

/** "112.4 gal × $3.459/gal · partial · 1,045 mi since last fill-up · 16:20 engine hours" (as entered). */
export const detailLine = (f: Fillup): string =>
  [`${trim(f.gallons)} gal × ${pricePerGal(f.pricePerGal)}`, f.partial ? 'partial fill' : '',
    f.gaugePct !== undefined ? `gauge ${trim(f.gaugePct)}% before` : '',
    f.odometer !== null ? `${Math.round(f.odometer).toLocaleString('en-US')} mi since last fill-up` : '',
    f.engineMinutes != null ? `${engineClock(f.engineMinutes)} engine hours` : ''].filter(Boolean).join(' · ');

export interface FillupTotals { count: number; gallons: number; spendUsd: number; avgPrice: number | null; savedUsd: number }
export function fillupTotals(list: readonly Fillup[]): FillupTotals {
  const gallons = list.reduce((s, f) => s + f.gallons, 0);
  const spendUsd = list.reduce((s, f) => s + f.totalUsd, 0);
  const savedUsd = Math.round(list.reduce((sum, f) => sum + (savingsUsd(f) ?? 0), 0) * 100) / 100;
  return { count: list.length, gallons, spendUsd, avgPrice: gallons > 0 ? spendUsd / gallons : null, savedUsd };
}
