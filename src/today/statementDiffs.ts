// For "Needs attention": per pay week (its Monday), how many lines of the pay statement differ from the loads and
// fill-ups the app has (moved out of page.ts, 2026-12-17).
import type { Load } from '../loads/api';
import { mondayOf } from '../loads/weeks';
import { sharedFillups } from '../fuel/fillupStore';
import { sharedCostStore } from '../money/costs';
import { reconcile } from '../money/reconcile';
import { sharedSettlements } from '../money/settlement';
import type { WorkModel } from '../work/types';
import { statementDiffCount } from './attention';

export function statementDiffs(loads: Load[], m: WorkModel): Map<string, number> {
  const out = new Map<string, number>();
  const fillups = sharedFillups().all();
  const costs = sharedCostStore().get();
  for (const s of sharedSettlements().all()) {
    const key = mondayOf(s.periodStart);
    const n = statementDiffCount(reconcile(s, loads, fillups, costs, m.weeks.find((w) => w.key === key)?.trips.map((t) => t.load) ?? []));
    if (n > 0) out.set(key, n);
  }
  return out;
}
