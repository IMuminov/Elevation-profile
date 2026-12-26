// The gross-to-net waterfall (design G2) of a week or of one load, as rows: the gross, each cost, and the net. Pure.
// The rows always add up to the net the ledger computed. A week's waterfall is by the paycheck
// (docs/WEEKS_TRIPS_PLAN.md §4.7): the fuel is what was bought, so its rows add up to the net with nothing left over;
// should they not, the difference is a row of its own, never hidden.
import type { LoadMoney, WeekMoney } from './ledger';
import { waitingText } from './summary';

export type WaterfallId = 'gross' | 'cut' | 'fuel' | 'tolls' | 'fixed' | 'truck' | 'maint' | 'oneoff' | 'pending' | 'net';

export interface WaterfallRow {
  id: WaterfallId;
  label: string;
  kind: 'start' | 'cost' | 'pending' | 'total';
  /**
   * Dollars. A start or total row: the amount itself. A cost row: the amount taken off (positive). A pending row (not in
   * the net yet): what it takes off (negative when it adds back). Null when not known yet; `missing` then says why.
   */
  usd: number | null;
  missing?: string;
  note?: string;
}

/** Below a cent a difference is rounding, not a row. */
const CENT = 0.005;

/** A week's waterfall: gross, then every non-zero cost, then the net. */
export function weekWaterfall(m: WeekMoney): WaterfallRow[] {
  const settled = m.settlementId !== null;
  const costs: WaterfallRow[] = [
    { id: 'cut', label: 'Company', kind: 'cost', usd: m.cutUsd },
    { id: 'fuel', label: 'Fuel bought', kind: 'cost', usd: m.fuelBoughtUsd },
    { id: 'tolls', label: 'Tolls', kind: 'cost', usd: m.tollsUsd },
    { id: 'fixed', label: settled ? 'Carrier deductions' : 'Fixed costs', kind: 'cost', usd: m.fixedUsd,
      note: settled ? 'from the statement' : m.daysCounted < 7 ? `${m.daysCounted} of 7 days` : undefined },
    { id: 'truck', label: 'Truck mileage', kind: 'cost', usd: m.truckMileageUsd },
    { id: 'maint', label: 'Maintenance', kind: 'cost', usd: m.maintUsd },
    { id: 'oneoff', label: 'Other costs', kind: 'cost', usd: m.otherCostsUsd },
  ];
  const rows: WaterfallRow[] = [{ id: 'gross', label: 'Gross', kind: 'start', usd: m.grossUsd }, ...costs.filter((c) => Math.abs(c.usd ?? 0) >= CENT)];
  // loads with no rate are not in the gross yet; the net is the paycheck's all the same
  const waiting = waitingText(0, m.noRate) ?? undefined;
  if (m.netUsd === null) {
    rows.push({ id: 'net', label: 'Net', kind: 'total', usd: null, missing: 'pending', note: waiting });
    return rows;
  }
  // the rows are the paycheck's lines, so they add up to the net; a difference of a cent or more is shown, never hidden
  const diff = rows.reduce((t, r) => t + (r.kind === 'start' ? r.usd ?? 0 : -(r.usd ?? 0)), 0) - m.netUsd;
  if (Math.abs(diff) >= CENT) rows.push({ id: 'pending', label: 'Not in the net yet', kind: 'pending', usd: diff, note: waiting });
  rows.push({ id: 'net', label: waiting ? 'Net so far' : 'Net', kind: 'total', usd: m.netUsd, ...(waiting ? { note: waiting } : {}) });
  return rows;
}

/** One load's waterfall: gross − company − fuel − tolls = net. Tolls stay even at $0 (the load sheet edits them). */
export function loadWaterfall(m: LoadMoney, cutLabel = 'Company'): WaterfallRow[] {
  const noRate = m.grossUsd === null;
  return [
    { id: 'gross', label: 'Gross', kind: 'start', usd: m.grossUsd, missing: '—' },
    { id: 'cut', label: cutLabel, kind: 'cost', usd: m.cutUsd, missing: '—' },
    { id: 'fuel', label: 'Fuel', kind: 'cost', usd: m.fuelUsd, missing: 'pending' },
    { id: 'tolls', label: 'Tolls', kind: 'cost', usd: m.tollsKnown ? m.tollsUsd : null, missing: 'not known yet' },
    { id: 'net', label: 'Net', kind: 'total', usd: m.netUsd, missing: noRate ? '—' : 'pending' },
  ];
}

/** What the rows add up to (gross − costs − pending); equals the total row's amount when every row is known. */
export function waterfallSum(rows: readonly WaterfallRow[]): number {
  return rows.reduce((t, r) => (r.kind === 'start' ? t + (r.usd ?? 0) : r.kind === 'total' ? t : t - (r.usd ?? 0)), 0);
}
