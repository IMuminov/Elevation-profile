// "Needs attention" on the Today page: what the owner should still do. Pure functions over the money model.
import { TODAY_UI } from '../config';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import type { WeekEntry } from '../finance-page/model';
import type { Reconciliation } from '../money/reconcile';
import type { WorkModel } from '../work/types';

export type AttentionKind = 'no-rate' | 'fuel-pending' | 'statement' | 'no-tap';
export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  title: string;
  detail: string;
  /** The load it is about (no-rate, fuel-pending, no-tap) or the statement's pay week (statement). */
  loadId?: string;
  weekKey?: string;
}

const ORDER: Record<AttentionKind, number> = { 'no-rate': 0, 'fuel-pending': 1, statement: 2, 'no-tap': 3 };

/**
 * Delivered loads with no Delivered tap and no recording (docs/WEEKS_TRIPS_PLAN.md §6.5, Part 11): closed trips of the
 * newest `TODAY_UI.attentionWeeks` weeks whose "left the receiver" is only the load's own times (or the statement's),
 * newest first. A hand correction, a tap in the bot or the Trip Logger's stop each clear it.
 */
export function noTapItems(work: Pick<WorkModel, 'trips' | 'weeks'>): AttentionItem[] {
  const keys = new Set(work.weeks.filter((w) => w.status !== 'future').map((w) => w.key).sort().reverse().slice(0, TODAY_UI.attentionWeeks));
  return work.trips
    .filter((t) => t.status === 'closed' && t.weekKey !== null && keys.has(t.weekKey) && (t.delivery.depart?.src === 'board' || t.delivery.depart?.src === 'statement'))
    .sort((a, b) => (b.endTs ?? 0) - (a.endTs ?? 0))
    .map((t) => ({ id: `tap:${t.id}`, kind: 'no-tap' as const, title: routeTitle(t.load), detail: 'Delivered: no Delivered tap and no recording', loadId: t.id, weekKey: t.weekKey ?? undefined }));
}

/** How many things on a pay statement differ from the app: gross, week, loads the app lacks or has extra, fuel and prices. */
export function statementDiffCount(r: Reconciliation): number {
  const loads = r.loads.filter((l) => l.load === null || !l.sameWeek || (l.grossDiffUsd !== null && Math.abs(l.grossDiffUsd) >= 0.01)).length;
  return loads + r.extra.length + r.fuel.missing.length + r.fuel.priceDiffs.length;
}

/**
 * Loads with no rate, loads with a rate still waiting for fuel, and pay statements that differ from the app, for the
 * newest `TODAY_UI.attentionWeeks` weeks. `statementDiffs` maps a pay week's Monday to its difference count; `noTap` is
 * `noTapItems` of the work model (none until it is read).
 */
export function needsAttention(weeks: readonly WeekEntry[], statementDiffs: ReadonlyMap<string, number> = new Map(), noTap: readonly AttentionItem[] = []): AttentionItem[] {
  const items: AttentionItem[] = [];
  for (const w of weeks.slice(0, TODAY_UI.attentionWeeks)) {
    w.loads.forEach((load: Load, i) => {
      const m = w.money.loads[i];
      if (!m) return;
      if (load.rate === null || load.rate === undefined) {
        items.push({ id: `rate:${load.id}`, kind: 'no-rate', title: routeTitle(load), detail: 'No rate yet', loadId: load.id, weekKey: w.key });
      } else if (m.netUsd === null) {
        items.push({ id: `fuel:${load.id}`, kind: 'fuel-pending', title: routeTitle(load), detail: 'Waiting for fuel', loadId: load.id, weekKey: w.key });
      }
    });
    const n = statementDiffs.get(w.key) ?? 0;
    if (n > 0) items.push({ id: `stmt:${w.key}`, kind: 'statement', title: 'Pay statement differs', detail: `${n} ${n === 1 ? 'difference' : 'differences'} from your loads and fuel`, weekKey: w.key });
  }
  items.push(...noTap);
  // stable: kinds in order, newest week first inside a kind
  return items.map((it, i) => ({ it, i })).sort((a, b) => ORDER[a.it.kind] - ORDER[b.it.kind] || a.i - b.i).map((x) => x.it).slice(0, TODAY_UI.attentionMax);
}
