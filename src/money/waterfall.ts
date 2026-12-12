// The gross-to-net waterfall (design G2) of a week or of one load, as rows: the gross, each cost, and the net. Pure.
// The rows always add up to the net the ledger computed: a week whose net leaves out some loads (waiting for fuel, no
// rate) gets one "Not in the net yet" row for exactly that difference, so nothing is hidden and nothing double counted.
import type { LoadMoney, WeekMoney } from './ledger';
import { waitingText } from './summary';

export type WaterfallId = 'gross' | 'cut' | 'fuel' | 'def' | 'tolls' | 'fixed' | 'truck' | 'maint' | 'oneoff' | 'pending' | 'net';

export interface WaterfallRow {
  id: WaterfallId;
  label: string;
  kind: 'start' | 'cost' | 'pending' | 'total';
  /**
   * Dollars. A start or total row: the amount itself. A cost row: the amount taken off (positive). The pending row: what it
   * takes off (negative when it adds back). Null when not known yet; `missing` then says why ("pending", "—").
   */
  usd: number | null;
  missing?: string;
  note?: string;
}

/** Below a cent a difference is rounding, not a row. */
const CENT = 0.005;

/** A week's waterfall: gross, then every non-zero cost, then (when the net leaves loads out) the difference, then the net. */
export function weekWaterfall(m: WeekMoney): WaterfallRow[] {
  const settled = m.settlementId !== null;
  const costs: WaterfallRow[] = [
    { id: 'cut', label: 'Company', kind: 'cost', usd: m.cutUsd },
    { id: 'fuel', label: 'Fuel + DEF', kind: 'cost', usd: (m.fuelUsd ?? 0) + m.defUsd },
    { id: 'tolls', label: 'Tolls', kind: 'cost', usd: m.tollsUsd },
    { id: 'fixed', label: settled ? 'Other deductions' : 'Fixed costs', kind: 'cost', usd: m.fixedUsd,
      note: settled ? 'from the statement' : m.daysCounted < 7 ? `${m.daysCounted} of 7 days` : undefined },
    { id: 'truck', label: 'Truck mileage', kind: 'cost', usd: m.truckMileageUsd },
    { id: 'maint', label: 'Maintenance', kind: 'cost', usd: m.maintUsd },
    { id: 'oneoff', label: 'One-off costs', kind: 'cost', usd: m.oneOffUsd },
  ];
  const rows: WaterfallRow[] = [{ id: 'gross', label: 'Gross', kind: 'start', usd: m.grossUsd }, ...costs.filter((c) => Math.abs(c.usd ?? 0) >= CENT)];
  const waiting = waitingText(m.pendingFuel, m.noRate) ?? undefined;
  if (m.netUsd === null) {
    rows.push({ id: 'net', label: 'Net', kind: 'total', usd: null, missing: 'pending', note: waiting });
    return rows;
  }
  const left = rows.reduce((t, r) => t + (r.kind === 'start' ? r.usd ?? 0 : -(r.usd ?? 0)), 0);
  const diff = left - m.netUsd;
  if (Math.abs(diff) >= CENT) rows.push({ id: 'pending', label: 'Not in the net yet', kind: 'pending', usd: diff, note: waiting });
  rows.push({ id: 'net', label: waiting ? 'Net so far' : 'Net', kind: 'total', usd: m.netUsd });
  return rows;
}

/** One load's waterfall: gross − company − fuel − DEF − tolls = net. Tolls stay even at $0 (the load sheet edits them). */
export function loadWaterfall(m: LoadMoney, cutLabel = 'Company'): WaterfallRow[] {
  const noRate = m.grossUsd === null;
  return [
    { id: 'gross', label: 'Gross', kind: 'start', usd: m.grossUsd, missing: '—' },
    { id: 'cut', label: cutLabel, kind: 'cost', usd: m.cutUsd, missing: '—' },
    { id: 'fuel', label: 'Fuel', kind: 'cost', usd: m.fuelUsd, missing: 'pending' },
    { id: 'def', label: 'DEF', kind: 'cost', usd: m.defUsd, missing: '—' },
    { id: 'tolls', label: 'Tolls', kind: 'cost', usd: m.tollsUsd },
    { id: 'net', label: 'Net', kind: 'total', usd: m.netUsd, missing: noRate ? '—' : 'pending' },
  ];
}

/** What the rows add up to (gross − costs − pending); equals the total row's amount when every row is known. */
export function waterfallSum(rows: readonly WaterfallRow[]): number {
  return rows.reduce((t, r) => (r.kind === 'start' ? t + (r.usd ?? 0) : r.kind === 'total' ? t : t - (r.usd ?? 0)), 0);
}
