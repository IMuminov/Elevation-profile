// "Needs attention" on the Today page (docs/WEEKS_TRIPS_PLAN.md §6.5): what the owner should still do, read off the one
// work model (I5). Loads without a rate or still waiting for fuel, pay statements that differ from the app, and the data
// gaps: a load without a weight, a fill-up without trip miles, a day the phone did not record, a delivered load with no
// Delivered tap and no recording. Pure.
import { TODAY_UI, WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import { routeTitle } from '../loads/format';
import type { OneOffExpense } from '../money/costs';
import type { Reconciliation } from '../money/reconcile';
import { applySettledFuel, settlementFuelId } from '../money/settled';
import type { Settlement } from '../money/settlement';
import { usdCents } from '../money/summary';
import { addDays, dateIn, mondayOfDate } from '../work/clock';
import type { Week, WorkModel } from '../work/types';

export type AttentionKind = 'no-rate' | 'fuel-pending' | 'fuel-check' | 'statement' | 'no-tap' | 'no-weight' | 'fillup-miles' | 'no-recording';
export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  title: string;
  detail: string;
  /** The load it is about (no-rate, fuel-pending, no-tap, no-weight). */
  loadId?: string;
  /** The week it is about (statement, fillup-miles, no-recording; and the load's week). */
  weekKey?: string;
}

const ORDER: Record<AttentionKind, number> = { 'no-rate': 0, 'fuel-pending': 1, 'fuel-check': 2, statement: 3, 'no-tap': 4, 'no-weight': 5, 'fillup-miles': 6, 'no-recording': 7 };

/** The weeks attention looks at: this calendar week, the `TODAY_UI.attentionWeeks` − 1 before it and the booked weeks after it, newest first. */
export function attentionWeeks(work: Pick<WorkModel, 'weeks' | 'today'>): Week[] {
  const oldest = addDays(mondayOfDate(work.today), -7 * (TODAY_UI.attentionWeeks - 1));
  return work.weeks.filter((w) => w.key >= oldest).sort((a, b) => (a.key < b.key ? 1 : -1));
}

/**
 * Delivered loads with no Delivered time (Part 11): closed trips of the attention weeks whose "left the receiver" is only
 * the load's own times (or the statement's), newest first. A correction, a Delivered time (bot or app) or the Trip
 * Logger seeing the truck leave the receiver's exact address clears it.
 */
export function noTapItems(work: Pick<WorkModel, 'trips' | 'weeks' | 'today'>): AttentionItem[] {
  const keys = new Set(attentionWeeks(work).map((w) => w.key));
  return work.trips
    .filter((t) => t.status === 'closed' && t.weekKey !== null && keys.has(t.weekKey) && (t.delivery.depart?.src === 'board' || t.delivery.depart?.src === 'statement'))
    .sort((a, b) => (b.endTs ?? 0) - (a.endTs ?? 0))
    .map((t) => ({ id: `tap:${t.id}`, kind: 'no-tap' as const, title: routeTitle(t.load), detail: 'Delivered: no Delivered time given', loadId: t.id, weekKey: t.weekKey ?? undefined }));
}

/** How many things on a pay statement differ from the app: gross, week, loads the app lacks or has extra, fuel and prices. */
export function statementDiffCount(r: Reconciliation): number {
  const loads = r.loads.filter((l) => l.load === null || !l.sameWeek || (l.grossDiffUsd !== null && Math.abs(l.grossDiffUsd) >= 0.01)).length;
  return loads + r.extra.length + r.fuel.missing.length + r.fuel.priceDiffs.length;
}

const DAY_LABEL = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = (date: string): string => DAY_LABEL.format(new Date(`${date}T12:00:00Z`));

/**
 * Days the phone did not record: every past day (on the week clock) of the attention weeks from the first trip's start
 * to yesterday that has no minute of track. Nothing when the Trip Logger has never recorded (no track at all).
 */
export function unrecordedDays(work: Pick<WorkModel, 'weeks' | 'trips' | 'track' | 'today'>): string[] {
  if (!work.track || !work.track.samples.length) return [];
  const have = new Set(work.track.samples.map((s) => dateIn(s.t0, WORK.weekZone)));
  const first = work.trips.find((t) => t.startTs !== null)?.startTs;
  if (first === undefined || first === null) return [];
  const weeks = attentionWeeks(work);
  if (!weeks.length) return [];
  const oldest = weeks[weeks.length - 1]!.key;
  const out: string[] = [];
  for (let d = [dateIn(first, WORK.weekZone), oldest].sort()[1]!; d < work.today; d = addDays(d, 1)) if (!have.has(d)) out.push(d);
  return out.reverse();
}

export interface AttentionInput {
  work: Pick<WorkModel, 'trips' | 'weeks' | 'track' | 'today'>;
  fillups: readonly Fillup[];
  /** A pay week's Monday → the number of differences of its statement. */
  statementDiffs?: ReadonlyMap<string, number>;
  /** A pay week's Monday → what its statement says the app's money or fuel is wrong about, in words (statementDiffs.ts). */
  statementFaults?: ReadonlyMap<string, readonly StatementFault[]>;
}
export interface StatementFault { title: string; detail: string }

/** The billed fill-ups the app does not count at all (deleted, or never saved): the MPG of the trips around one is too high. */
export function missingFuelFaults(s: Settlement, fillups: readonly Fillup[]): StatementFault[] {
  const have = applySettledFuel(fillups, [s]).filter((f) => f.settlement === s.id && !fillups.some((x) => x.id === f.id));
  return s.fuel.filter((t) => have.some((f) => f.id === settlementFuelId(s, t))).map((t) => ({
    title: 'A billed fill-up is not counted',
    detail: `${dayLabel(t.date)}, ${t.city}, ${t.state}, ${t.gallons.toFixed(1)} gal: trips around it show too many miles per gallon. If it is yours, add it again`,
  }));
}

/** A cost added by hand that repeats the statement's own tolls: the week takes them off twice. */
export function tollsTwiceFaults(s: Settlement, oneOffs: readonly OneOffExpense[]): StatementFault[] {
  const tolls = s.deductions.filter((d) => d.kind === 'toll').reduce((t, d) => t + d.usd, 0) || s.tolls.reduce((t, x) => t + x.usd, 0);
  if (!(tolls > 0)) return [];
  const monday = mondayOfDate(s.periodStart);
  return oneOffs.filter((e) => /toll/i.test(e.name) && e.date >= monday && e.date < addDays(monday, 7) && Math.abs(e.usd - tolls) < 1).map((e) => ({
    title: 'Tolls counted twice', detail: `“${e.name}”, ${usdCents(e.usd)}, is on the pay statement too. Delete the cost`,
  }));
}

/** Every row, kinds in order, newest week first inside a kind, at most `TODAY_UI.attentionMax`. */
export function needsAttention(i: AttentionInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  const weeks = attentionWeeks(i.work);
  const keys = new Set(weeks.map((w) => w.key));
  for (const w of weeks) {
    for (const t of w.trips) {
      const base = { title: routeTitle(t.load), loadId: t.id, weekKey: w.key };
      if (t.load.rate === null || t.load.rate === undefined) items.push({ ...base, id: `rate:${t.id}`, kind: 'no-rate', detail: 'No rate yet' });
      else if (t.status === 'closed' && t.money.fuelUsd === null) items.push({ ...base, id: `fuel:${t.id}`, kind: 'fuel-pending', detail: 'Waiting for fuel' });
      if (t.fuel.mpg !== null && t.fuel.mpg > TODAY_UI.attentionMpgMax) items.push({ ...base, id: `mpg:${t.id}`, kind: 'fuel-check', detail: `${t.fuel.mpg.toFixed(1)} mpg is too good to be true: a fill-up is probably missing` });
      if (t.weight.cargoLb.src === 'assumed') items.push({ ...base, id: `weight:${t.id}`, kind: 'no-weight', detail: 'No weight: tap ⚖️ Weight in the bot' });
    }
    (i.statementFaults?.get(w.key) ?? []).forEach((f, k) => items.push({ id: `fault:${w.key}:${k}`, kind: 'statement', ...f, weekKey: w.key }));
    const n = i.statementDiffs?.get(w.key) ?? 0;
    if (n > 0) items.push({ id: `stmt:${w.key}`, kind: 'statement', title: 'Pay statement differs', detail: `${n} ${n === 1 ? 'difference' : 'differences'} from your loads and fuel`, weekKey: w.key });
  }
  items.push(...noTapItems(i.work));
  const byId = new Map(i.fillups.map((f) => [f.id, f]));
  for (const w of weeks) {
    for (const id of w.fuel.fillupIds) {
      const f = byId.get(id);
      if (f && f.odometer === null) items.push({ id: `fmiles:${id}`, kind: 'fillup-miles', title: `Fill-up ${f.location.label ?? ''}`.trim(), detail: `${f.when.slice(0, 10)}: no trip miles, so that tank’s MPG is an estimate`, weekKey: w.key });
    }
  }
  for (const d of unrecordedDays(i.work)) {
    const week = weeks.find((w) => w.key <= d && d < addDays(w.key, 7));
    if (week && keys.has(week.key)) items.push({ id: `rec:${d}`, kind: 'no-recording', title: `${dayLabel(d)}: not recorded`, detail: 'The Trip Logger phone did not record this day', weekKey: week.key });
  }
  // two loads on the same road: the pickup day tells them apart
  const dayOf = (id: string): string | null => { const ts = i.work.trips.find((t) => t.id === id)?.startTs; return ts == null ? null : dayLabel(dateIn(ts, WORK.weekZone)); };
  for (const it of items) {
    if (!it.loadId || !items.some((x) => x.loadId && x.loadId !== it.loadId && x.title === it.title)) continue;
    const day = dayOf(it.loadId);
    if (day) it.detail = `${day}. ${it.detail}`;
  }
  return items.map((it, k) => ({ it, k })).sort((a, b) => ORDER[a.it.kind] - ORDER[b.it.kind] || a.k - b.k).map((x) => x.it).slice(0, TODAY_UI.attentionMax);
}
