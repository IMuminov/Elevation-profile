// The ledger's inputs read off a work model, so the pages that still group loads by week themselves (Money, Today) get
// each trip's fuel and each week's facts from the one model (I5). Pure.
import type { CostSettings } from '../money/costs';
import { ledgerInputs, type LedgerInputs } from '../money/ledger';
import type { SettledLookup } from '../money/settled';
import { lacking } from './tripMoney';
import type { WorkModel } from './types';
import { weekFactsOf } from './weekTotals';

export function ledgerOf(model: WorkModel, costs: CostSettings, settled?: SettledLookup): LedgerInputs {
  const trips = new Map(model.trips.map((t) => [t.load.id, t]));
  const weeks = new Map(model.weeks.map((w) => [w.key, w]));
  return ledgerInputs((id) => trips.get(id)?.fuel ?? null, costs, settled, {
    week: (k) => { const w = weeks.get(k); return w ? weekFactsOf(w) : null; },
    trip: (id) => { const t = trips.get(id); return t ? { money: t.money, label: lacking(t) ?? t.load.loadNo ?? t.id } : null; },
  });
}
