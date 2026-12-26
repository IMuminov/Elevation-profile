// The trip's receipt (docs/WEEKS_TRIPS_PLAN.md §6.3 section 3, §4.6): Gross − Company − Fuel − Tolls = Earned;
// − Truck costs for the miles − Share of fixed costs (N h of 168) = Net. Under it, small: "Before this load: …".
// `receiptRows` is pure: the rows add up to the trip's earned and net.
import { WORK } from '../config';
import { usdWhole } from '../money/summary';
import type { WaterfallRow } from '../money/waterfall';
import { waterfallChart } from '../chart/waterfall';
import { h } from '../ui/dom';
import { tripHours } from '../work/tripMoney';
import type { Trip } from '../work/types';
import { hoursText, numMiles, WORDS } from './words';

export interface ReceiptRows { earned: WaterfallRow[]; net: WaterfallRow[] }

export function receiptRows(t: Trip, now: number): ReceiptRows {
  const m = t.money;
  const noRate = m.grossUsd === null;
  const hours = tripHours(t, now);
  const earned: WaterfallRow[] = [
    { id: 'gross', label: 'Gross', kind: 'start', usd: m.grossUsd, missing: '—' },
    { id: 'cut', label: 'Company', kind: 'cost', usd: m.cutUsd, missing: '—' },
    { id: 'fuel', label: 'Fuel', kind: 'cost', usd: m.fuelUsd, missing: 'pending', note: t.fuel.measuredShare < 1 && m.fuelUsd !== null ? 'estimate' : undefined },
    { id: 'tolls', label: 'Tolls', kind: 'cost', usd: m.tollsKnown === false ? null : m.tollsUsd, missing: 'not known yet' },
    { id: 'net', label: 'Earned', kind: 'total', usd: m.earnedUsd, missing: noRate ? '—' : 'pending' },
  ];
  const net: WaterfallRow[] = [
    { id: 'gross', label: 'Earned', kind: 'start', usd: m.earnedUsd, missing: noRate ? '—' : 'pending' },
    { id: 'truck', label: 'Truck costs for the miles', kind: 'cost', usd: m.truckUsd, missing: '—' },
    { id: 'fixed', label: 'Share of fixed costs', kind: 'cost', usd: m.fixedUsd, note: `${hoursText(hours)} of ${WORK.hoursPerWeek} h` },
    { id: 'net', label: 'Net', kind: 'total', usd: m.netUsd, missing: noRate ? '—' : 'pending' },
  ];
  return { earned, net };
}

/** "Before this load: 96 empty mi, 18 h 30 min between loads (in the week's costs)". */
export function beforeLine(t: Trip): string | null {
  const b = t.before;
  if (!b) return null;
  return `Before this load: ${b.emptyMiles ? `${numMiles(b.emptyMiles)} empty, ` : ''}${hoursText(b.hours)} ${WORDS.between.toLowerCase()} (in the week's costs)`;
}

export function tripReceipt(t: Trip, now: number): HTMLElement {
  const r = receiptRows(t, now);
  const before = beforeLine(t);
  return h('section', { class: 'ns-group wk-receipt', 'aria-label': 'Receipt' },
    waterfallChart({ rows: r.earned, format: usdWhole, step: 1, title: 'What the trip earned' }),
    waterfallChart({ rows: r.net, format: usdWhole, step: 1, title: 'After the truck’s own costs' }),
    before ? h('p', { class: 'ns-note wk-before' }, before) : null);
}
