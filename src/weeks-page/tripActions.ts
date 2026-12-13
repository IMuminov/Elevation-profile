// Two actions of the Trip screen that write elsewhere: the tolls typed on a load (the costs store, as the old load
// sheet kept them) and the load's background fuel estimate (its state, Retry and Recalculate).
import { openFormSheet } from '../finance-page/formSheet';
import type { FuelView } from '../loads/fuelService';
import { fuelStatus } from '../loads/fuelView';
import type { CostStore } from '../money/costs';
import type { Trip } from '../work/types';

/** "Tolls on this load": a sheet with one dollar box; empty or 0 removes them. The work model reads the costs again. */
export function editTolls(costs: CostStore, t: Trip, opener: HTMLElement): void {
  const id = t.load.id;
  const now = costs.get().tolls[id];
  openFormSheet({
    title: 'Tolls on this load', opener, submitLabel: 'Save',
    fields: [{ id: 'tolls', label: 'Tolls paid on this load ($)', kind: 'usd', value: now ? String(now) : '' }],
    onSubmit: (v) => {
      const c = costs.get();
      const next = { ...c.tolls };
      if (typeof v.tolls === 'number' && v.tolls > 0) next[id] = v.tolls; else delete next[id];
      costs.set({ ...c, tolls: next });
    },
  });
}

/** The load's fuel estimate line: calculating, failed (Retry), addresses changed (Recalculate) or its saved note. */
export function fuelStatusOf(fuel: Pick<FuelView, 'lookupRecords' | 'state' | 'retry' | 'recalculate'>, t: Trip): HTMLElement | null {
  return fuelStatus(t.load, {
    fuelRecords: fuel.lookupRecords(), fuelState: (id) => fuel.state(id),
    onFuelAction: (l, a) => { if (a === 'retry') fuel.retry(l.id); else fuel.recalculate(l.id); },
  });
}
