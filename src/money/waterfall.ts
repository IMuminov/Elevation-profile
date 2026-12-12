// The gross-to-net waterfall (design G2) of a week or of one load, as rows: the gross, each cost, and the net. Pure.
// The rows always add up to the net the ledger computed. A week whose net leaves out some loads gets up to two honest
// rows for exactly that difference, so nothing is hidden and nothing double counted: the pay (after the cut and their
// tolls) of the loads waiting for fuel, set aside until their fuel is known, and the costs (fuel, DEF, tolls) of the
// loads with no rate, added back because the net does not count those loads yet.
import type { LoadMoney, WeekMoney } from './ledger';
import { waitingText } from './summary';

export type WaterfallId = 'gross' | 'cut' | 'fuel' | 'def' | 'tolls' | 'fixed' | 'truck' | 'maint' | 'oneoff' | 'waiting' | 'norate' | 'pending' | 'net';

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
  const out = notInNet(m.loads);
  // the no-rate row takes what is left of the difference, so the rows add up to the net exactly
  const noRateUsd = diff - out.waitingUsd;
  if (Math.abs(out.waitingUsd) >= CENT) {
    rows.splice(1, 0, {
      id: 'waiting', label: 'Waiting for fuel', kind: 'pending', usd: out.waitingUsd,
      note: `${waitingText(m.pendingFuel, 0) ?? 'loads waiting for fuel'}: pay after the cut${out.waitingTolls ? ' and tolls' : ''}, counted once the fuel is known`,
    });
  }
  if (Math.abs(noRateUsd) >= CENT) {
    rows.push(m.noRate > 0
      ? { id: 'norate', label: 'Costs of loads with no rate', kind: 'pending', usd: noRateUsd,
        note: `${waitingText(0, m.noRate)}: not in the net until it has a rate` }
      // not expected (every load left out of the net is one of the two above); kept so the rows still add up
      : { id: 'pending', label: 'Not in the net yet', kind: 'pending', usd: noRateUsd, note: waiting });
  }
  rows.push({ id: 'net', label: waiting ? 'Net so far' : 'Net', kind: 'total', usd: m.netUsd });
  return rows;
}

/**
 * The loads the week's net leaves out, by kind: the pay after the cut and tolls of those with a rate (waiting for fuel),
 * which the gross row holds but the net does not. Pure.
 */
function notInNet(loads: readonly LoadMoney[]): { waitingUsd: number; waitingTolls: number } {
  let waitingUsd = 0, waitingTolls = 0;
  for (const l of loads) {
    if (l.netUsd !== null || l.grossUsd === null) continue;
    waitingUsd += l.grossUsd - (l.cutUsd ?? 0) - l.tollsUsd - (l.fuelUsd ?? 0) - (l.defUsd ?? 0);
    waitingTolls += l.tollsUsd;
  }
  return { waitingUsd, waitingTolls };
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
