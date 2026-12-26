// THE RULE: what a pay settlement says was charged or paid supersedes what was typed in (the fuel card app's discounted
// price can differ from what is billed that day). Applied here once, so every page sees it:
//  - a load on a statement takes the statement's gross as its rate, and counts in the statement's pay week;
//  - a fill-up of the same day and about the same gallons takes the billed gallons, price and total; a billed
//    transaction with no fill-up is added (same id the bot gives it);
//  - in a settled week the ledger uses the statement's earnings, fuel, tolls and deductions instead of the fill-ups and
//    the typed weekly costs (maintenance and the costs added by hand, which are not on the statement, still count);
//  - a settled load's fuel is its trip's share of the fill-ups (docs/WEEKS_TRIPS_PLAN.md §4.4), not a share of the
//    statement's fuel.
// What was typed is kept beside the statement's figure (typedRate, typedTotalUsd …) for the cross-check. Pure.
import type { Load } from '../loads/api';
import { mondayOf } from '../loads/weeks';
import { wallClock, type Fillup } from '../fuel/fillups';
import type { Settlement, SettlementFuel } from './settlement';

const norm = (s: string | null | undefined): string => (s ?? '').trim().toUpperCase();
const cents = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

/** The statement and line of a load number, newest statement first. */
function lineOf(settlements: readonly Settlement[], loadNo: string | null): { s: Settlement; gross: number; paid: number } | null {
  if (!loadNo) return null;
  for (const s of settlements) {
    const l = s.loads.find((x) => norm(x.loadNo) === norm(loadNo));
    if (l) return { s, gross: l.grossUsd, paid: l.paidUsd };
  }
  return null;
}

/** Loads with the statements applied: the settled gross as the rate, the pay week as the week. */
export function applySettledLoads(loads: readonly Load[], settlements: readonly Settlement[]): Load[] {
  if (!settlements.length) return [...loads];
  return loads.map((l) => {
    const hit = lineOf(settlements, l.loadNo);
    if (!hit) return l;
    const typedRate = l.typedRate !== undefined ? l.typedRate : l.rate;
    return { ...l, rate: hit.gross, typedRate, settlementId: hit.s.id, settledWeek: mondayOf(hit.s.periodStart) };
  });
}

/** The id of a billed transaction that had no fill-up (the bot uses the same one, so the two never both appear). The
 *  second transaction of the same day on a statement ends in "-2", the third in "-3". */
export function settlementFuelId(s: Settlement, t: SettlementFuel): string {
  const base = `S${s.id.replace(/\D/g, '')}-${t.date.replace(/-/g, '')}`;
  const n = s.fuel.filter((x) => x.date === t.date).indexOf(t);
  return n > 0 ? `${base}-${n + 1}` : base;
}
/** The bot's name for a transaction (load-board-bot `src/settlements.js` txKey). */
const txKey = (t: SettlementFuel): string => `${t.date} ${t.city} ${t.state} ${t.gallons}`;
/** The fill-up's date on the clock where it was filled (a "Now" fill-up is a UTC instant, read in its own zone: the fuel
 *  card dates a transaction on the station's clock, so 11 PM in Mountain time is that day, not New York's next one). */
export const fillupDay = (f: Pick<Fillup, 'when' | 'whenIsNow' | 'tz'>): string => (wallClock(f) ?? f.when).slice(0, 10);
const sameFill = (f: Fillup, t: SettlementFuel): boolean => fillupDay(f) === t.date && Math.abs(f.gallons - t.gallons) <= 1;

/** Which fill-up (index in `fillups`) each of a statement's transactions applies to: the one carrying its id; else one of
 *  that day within 1 gallon, the closest pairs first, so two transactions the same day each take their own. Indexes in
 *  `claimed` are taken already; the ones matched here are added to it. Same rule as the bot's. */
function billedMatches(fillups: readonly Fillup[], s: Settlement, claimed: Set<number>): Map<SettlementFuel, number> {
  const out = new Map<SettlementFuel, number>();
  for (const t of s.fuel) {
    const i = fillups.findIndex((f, k) => !claimed.has(k) && f.id === settlementFuelId(s, t));
    if (i >= 0) { out.set(t, i); claimed.add(i); }
  }
  // the bot matched it (a day off, or the gallons a little off): the fill-up says which transaction it is
  for (const t of s.fuel) {
    if (out.has(t)) continue;
    const i = fillups.findIndex((f, k) => !claimed.has(k) && f.settlement === s.id && f.settlementTx === txKey(t));
    if (i >= 0) { out.set(t, i); claimed.add(i); }
  }
  const pairs: { t: SettlementFuel; k: number; d: number }[] = [];
  for (const t of s.fuel) {
    if (out.has(t)) continue;
    fillups.forEach((f, k) => { if (!claimed.has(k) && sameFill(f, t)) pairs.push({ t, k, d: Math.abs(f.gallons - t.gallons) }); });
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { t, k } of pairs) {
    if (out.has(t) || claimed.has(k)) continue;
    out.set(t, k);
    claimed.add(k);
  }
  return out;
}

/** Fill-ups with the statements' fuel applied (billed figures win; missing transactions added). Newest first. */
export function applySettledFuel(fillups: readonly Fillup[], settlements: readonly Settlement[], removed: ReadonlySet<string> = new Set()): Fillup[] {
  const out = fillups.map((f) => ({ ...f }));
  const claimed = new Set<number>(); // a fill-up takes one transaction only
  for (const s of settlements) {
    const matched = billedMatches(out, s, claimed);
    for (const t of s.fuel) {
      const billed = { gallons: t.gallons, pricePerGal: round4(t.invoiceUsd / t.gallons), totalUsd: t.invoiceUsd, retailPerGal: round4(t.retailUsd / t.gallons), settlement: s.id };
      const i = matched.get(t) ?? -1;
      if (i >= 0) {
        const f = out[i]!;
        out[i] = { ...f, ...billed, typedTotalUsd: f.typedTotalUsd ?? (f.settlement ? undefined : f.totalUsd) };
      } else if (!removed.has(settlementFuelId(s, t))) { // a billed fill-up the owner deleted stays deleted
        out.push({ id: settlementFuelId(s, t), ...billed, receiptNo: null, odometer: null, when: t.date, whenIsNow: false, location: { lat: null, lng: null, label: `${t.city}, ${t.state}` }, addedAt: s.statementDate });
        claimed.add(out.length - 1);
      }
    }
  }
  return out.sort((a, b) => fillupDay(b).localeCompare(fillupDay(a)));
}

/** A settled load's money, from its statement: its gross, the company's cut (gross − paid), the tolls with its load number. */
export interface SettledLoad { settlementId: string; grossUsd: number; cutUsd: number; tollsUsd: number }
/** A settled week, straight from the statement. */
export interface SettledWeek {
  settlement: Settlement;
  grossUsd: number;
  /** Gross − earnings: the company's share. */
  cutUsd: number;
  fuelUsd: number;
  fuelGal: number;
  tollsUsd: number;
  /** Every other deduction (rental, insurance, fees, deposit) minus reimbursements and other pay. Advances are left out:
   *  they are pay received earlier and taken back here, so they change when the money came, not how much was made. */
  otherUsd: number;
  /** The truck mileage charge, and the truck miles it stands for (charge ÷ rate; null without a rate). */
  truckMileageUsd: number;
  truckMiles: number | null;
  netPayUsd: number;
}
/** The carrier's charge per truck mile, from the newest statement that prints one. */
export interface MileageRate { perMi: number; settlementId: string }
export interface SettledLookup {
  load(id: string): SettledLoad | null;
  week(monday: string): SettledWeek | null;
  /** Charged on every truck mile of a week not settled yet; null until a statement gives the rate. */
  mileageRate(): MileageRate | null;
}

export const NO_SETTLED: SettledLookup = { load: () => null, week: () => null, mileageRate: () => null };

/** The newest statement's truck mileage rate. */
export function mileageRateOf(settlements: readonly Settlement[]): MileageRate | null {
  for (const s of settlements) {
    const d = s.deductions.find((x) => x.kind === 'mileage' && x.ratePerMi);
    if (d?.ratePerMi) return { perMi: d.ratePerMi, settlementId: s.id };
  }
  return null;
}

/** The lookup the ledger reads. `loads` are the app's loads (already through applySettledLoads or not). */
export function settledLookup(settlements: readonly Settlement[], loads: readonly Load[]): SettledLookup {
  if (!settlements.length) return NO_SETTLED;
  const rate = mileageRateOf(settlements);
  const byLoad = new Map<string, SettledLoad>();
  const byWeek = new Map<string, SettledWeek>();
  // a load's tolls are often billed a week or two after it is paid: they are the load's whichever statement lists them.
  // (A week's tolls stay those of its own statement, so its net is the paycheck's; the work view's other costs take up
  // the difference, I8.) A statement sent twice counts once.
  const statements = [...new Map(settlements.map((s) => [s.id, s])).values()];
  const tollsOf = (loadNo: string): number => cents(statements.flatMap((s) => s.tolls).filter((t) => norm(t.loadNo) === norm(loadNo)).reduce((a, t) => a + t.usd, 0));
  for (const s of settlements) {
    const monday = mondayOf(s.periodStart);
    if (byWeek.has(monday)) continue; // newest first: one statement per week
    const fuelUsd = cents(s.fuel.reduce((a, t) => a + t.invoiceUsd, 0));
    const fuelGal = s.fuel.reduce((a, t) => a + t.gallons, 0);
    const tollsUsd = cents(s.tolls.reduce((a, t) => a + t.usd, 0));
    const grossUsd = cents(s.loads.reduce((a, l) => a + l.grossUsd, 0));
    const fuelDeducted = s.deductions.filter((d) => d.kind === 'fuel').reduce((a, d) => a + d.usd, 0);
    const tollDeducted = s.deductions.filter((d) => d.kind === 'toll').reduce((a, d) => a + d.usd, 0);
    // the deductions are what was taken: when the transaction lists and the deduction lines differ, the lines win
    const fuelW = s.deductions.some((d) => d.kind === 'fuel') ? cents(fuelDeducted) : fuelUsd;
    const tollW = s.deductions.some((d) => d.kind === 'toll') ? cents(tollDeducted) : tollsUsd;
    const mileage = s.deductions.filter((d) => d.kind === 'mileage');
    const truckMileageUsd = cents(mileage.reduce((a, d) => a + d.usd, 0));
    const truckMiles = mileage.length && mileage.every((d) => d.ratePerMi) ? mileage.reduce((a, d) => a + d.usd / d.ratePerMi!, 0) : null;
    byWeek.set(monday, {
      settlement: s, grossUsd, cutUsd: cents(grossUsd - s.earningsUsd), fuelUsd: fuelW, fuelGal, tollsUsd: tollW,
      otherUsd: cents(s.deductionsUsd - fuelW - tollW - truckMileageUsd - s.otherPayUsd), truckMileageUsd, truckMiles, netPayUsd: s.netPayUsd,
    });
    for (const sl of s.loads) {
      const load = loads.find((l) => norm(l.loadNo) === norm(sl.loadNo));
      if (!load || byLoad.has(load.id)) continue;
      byLoad.set(load.id, {
        settlementId: s.id, grossUsd: sl.grossUsd, cutUsd: cents(sl.grossUsd - sl.paidUsd),
        tollsUsd: tollsOf(sl.loadNo),
      });
    }
  }
  return { load: (id) => byLoad.get(id) ?? null, week: (monday) => byWeek.get(monday) ?? null, mileageRate: () => rate };
}
