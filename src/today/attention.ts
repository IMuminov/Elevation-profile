// "Needs attention" on the Today page (docs/WEEKS_TRIPS_PLAN.md §6.5): what the owner should still do, read off the one
// work model (I5). Loads without a rate or still waiting for fuel, pay statements that differ from the app, and the data
// gaps: a load without a weight, a fill-up without trip miles, a day the phone did not record, a delivered load with no
// Delivered tap and no recording. Pure.
import { TODAY_UI, WORK } from '../config';
import type { Fillup } from '../fuel/fillups';
import { routeTitle } from '../loads/format';
import type { Reconciliation } from '../money/reconcile';
import { addDays, dateIn, mondayOfDate } from '../work/clock';
import type { Week, WorkModel } from '../work/types';

export type AttentionKind = 'no-rate' | 'fuel-pending' | 'statement' | 'no-tap' | 'no-weight' | 'fillup-miles' | 'no-recording';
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

const ORDER: Record<AttentionKind, number> = { 'no-rate': 0, 'fuel-pending': 1, statement: 2, 'no-tap': 3, 'no-weight': 4, 'fillup-miles': 5, 'no-recording': 6 };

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
      if (t.weight.cargoLb.src === 'assumed') items.push({ ...base, id: `weight:${t.id}`, kind: 'no-weight', detail: 'No weight: tap ⚖️ Weight in the bot' });
    }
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
  return items.map((it, k) => ({ it, k })).sort((a, b) => ORDER[a.it.kind] - ORDER[b.it.kind] || a.k - b.k).map((x) => x.it).slice(0, TODAY_UI.attentionMax);
}
