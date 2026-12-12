// Finance → Week, a week the carrier has settled. Its figures already supersede what was typed (src/money/settled.ts):
// this shows what the statement paid, then where the typed figures differed (loads, fuel, tolls, the company cut), and
// one row that turns its deductions into weekly cost estimates for the weeks not settled yet.
import type { Load } from '../loads/api';
import { weekLabel } from '../loads/weeks';
import { barMiles } from '../loads/summary';
import type { Fillup } from '../fuel/fillups';
import type { CostStore } from '../money/costs';
import { costsFromSettlement, reconcile, type LoadCheck } from '../money/reconcile';
import { deductionName, type Settlement } from '../money/settlement';
import { usdCents, usdWhole } from '../money/summary';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { toast } from '../ui/toast';
import type { WeekEntry } from './model';

export interface SettlementDeps {
  today: string;
  /** Every saved load (a statement's load may be counted in another week here). */
  loads: readonly Load[];
  fillups: readonly Fillup[];
  costs: CostStore;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-10' → 'Dec 10'. */
export const shortDate = (d: string): string => `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''} ${Number(d.slice(8, 10))}`;
const minus = (n: number): string => `− ${usdCents(n)}`;
const milesText = (mi: number): string => `${mi.toLocaleString('en-US', { maximumFractionDigits: 1 })} mi`;
const diff = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${usdCents(Math.abs(n))}`;
const diffMiles = (n: number): string => `${n >= 0 ? '+' : '−'}${Math.round(Math.abs(n)).toLocaleString('en-US')} mi`;
const newId = (): string => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function loadCheckRow(c: LoadCheck, today: string): HTMLElement {
  const s = c.statement;
  const bits: string[] = [];
  if (!c.load) bits.push('not in the app');
  else {
    if (c.grossDiffUsd === null) bits.push('no rate was typed');
    else if (c.grossDiffUsd !== 0) bits.push(`typed ${usdWhole(s.grossUsd + c.grossDiffUsd)} (${diff(c.grossDiffUsd)})`);
    if (!c.sameWeek && c.appWeek) bits.push(`moved here from ${weekLabel(c.appWeek, today).range || weekLabel(c.appWeek, today).name}`);
    const dh = c.load.miles.deadhead;
    if (s.emptyMiles > 0 || (dh ?? 0) > 0) bits.push(`empty ${Math.round(s.emptyMiles)} mi${dh != null ? ` (app ${Math.round(dh)})` : ''}`);
  }
  const ok = c.load !== null && c.grossDiffUsd === 0 && c.sameWeek;
  return row({
    title: `${s.loadNo} · ${s.from} → ${s.to}`, subtitle: bits.length ? bits.join(' · ') : 'same as typed',
    value: usdWhole(s.grossUsd), valueSub: ok ? 'same' : 'statement used', subTone: ok ? 'ok' : 'muted',
  });
}

/** Everything printed on the statement, in a sheet. */
function statementSheet(s: Settlement, opener: HTMLElement): void {
  const content = h('div', { class: 'ns-load-sheet' },
    h('p', { class: 'ns-note' }, `Pay week ${shortDate(s.periodStart)} – ${shortDate(s.periodEnd)} · statement ${shortDate(s.statementDate)} · check ${shortDate(s.checkDate)} · ${s.tariffPercent}% of gross`),
    rowGroup(s.loads.map((l) => row({
      title: `${l.loadNo} · ${l.from} → ${l.to}`, subtitle: `picked up ${shortDate(l.pickupDate)} · ${usdWhole(l.grossUsd)} gross · ${l.emptyMiles} empty mi`, value: usdCents(l.paidUsd),
    })), { heading: 'Earnings' }),
    rowGroup(s.deductions.map((d) => row({
      title: deductionName(d),
      subtitle: d.ratePerMi ? `${milesText(d.usd / d.ratePerMi)} × ${usdCents(d.ratePerMi)}/mi` : d.description && d.type !== d.description ? d.type : undefined,
      value: minus(d.usd),
    })), { heading: 'Deductions' }),
    rowGroup(s.fuel.map((f) => row({
      title: `${f.city}, ${f.state} · ${shortDate(f.date)}`, subtitle: `${f.gallons.toFixed(2)} gal · pump ${usdCents(f.retailUsd)} (${usdCents(f.retailUsd / f.gallons)}/gal)`,
      value: usdCents(f.invoiceUsd), valueSub: `${usdCents(f.invoiceUsd / f.gallons)}/gal`, subTone: 'muted',
    })), { heading: 'Fuel transactions' }),
    rowGroup(s.tolls.map((t) => row({ title: t.plaza, subtitle: [shortDate(t.date), t.loadNo].filter(Boolean).join(' · '), value: usdCents(t.usd) })), { heading: 'Toll transactions' }),
    rowGroup([row({ title: 'Net pay', value: usdCents(s.netPayUsd), tone: 'ok', subtitle: `${usdCents(s.earningsUsd)} earned − ${usdCents(s.deductionsUsd)}` })]));
  openSheet({ title: `Settlement ${s.id}`, content, opener });
}

export function settlementSection(s: Settlement, e: WeekEntry, deps: SettlementDeps): HTMLElement {
  const c = deps.costs.get();
  const r = reconcile(s, deps.loads, deps.fillups, c, e.loads);
  const details: HTMLElement = row({ title: 'Everything on the statement', subtitle: 'loads, deductions, fuel and tolls', onClick: () => statementSheet(s, details) });
  const paid = rowGroup([
    row({ title: 'Net pay', subtitle: `check ${shortDate(s.checkDate)} · ${s.loads.length} load${s.loads.length === 1 ? '' : 's'}`, value: usdCents(s.netPayUsd), tone: 'ok' }),
    row({ title: 'Earnings', subtitle: `${s.tariffPercent}% of ${usdWhole(s.loads.reduce((a, l) => a + l.grossUsd, 0))} gross`, value: usdCents(s.earningsUsd) }),
    row({ title: 'Fuel and tolls', subtitle: `${r.fuel.billedGal.toFixed(1)} gal billed · ${s.tolls.length} toll${s.tolls.length === 1 ? '' : 's'}`, value: minus(r.fuel.billedUsd + r.tollsUsd) }),
    row({ title: 'Other deductions', subtitle: 'rental, mileage, insurance, fees, deposit', value: minus(r.otherDeductionsUsd) }),
    details,
  ], { heading: `Settlement ${s.id}` });

  const fuelBits: string[] = [];
  if (r.fuel.missing.length) fuelBits.push(`added ${r.fuel.missing.map((m) => `${shortDate(m.date)} (${m.gallons} gal)`).join(', ')}`);
  for (const p of r.fuel.priceDiffs) fuelBits.push(`${shortDate(p.date)}: typed ${usdCents(p.appUsd)}, billed ${usdCents(p.billedUsd)}`);
  const fuelOk = !fuelBits.length;
  const tollOk = Math.abs(r.appTollsUsd - r.tollsUsd) < 0.01;
  const cutOk = r.cutPercent.app === r.cutPercent.statement;
  const m = e.money;
  // the DEF of loads not on the statement is in their own nets (added below), not taken off the net pay
  const extraDef = m.loads.filter((x) => x.settlementId !== s.id && x.fuelUsd !== null).reduce((t, x) => t + (x.defUsd ?? 0), 0);
  const notOnIt = m.defUsd - extraDef + m.maintUsd + m.oneOffUsd;
  const mileage = s.deductions.find((d) => d.kind === 'mileage');
  const loadMiles = e.loads.reduce((t, l) => t + (barMiles(l) ?? 0), 0);
  const mileageRow = mileage ? row({
    title: 'Truck mileage',
    subtitle: m.truckMiles !== null && mileage.ratePerMi
      ? `${milesText(m.truckMiles)} at ${usdCents(mileage.ratePerMi)}/mi · the loads here: ${milesText(Math.round(loadMiles))}`
      : 'no rate on the statement',
    value: usdCents(mileage.usd), valueSub: m.truckMiles !== null && loadMiles > 0 ? `${diffMiles(m.truckMiles - loadMiles)} vs loads` : undefined, subTone: 'muted',
  }) : null;
  const checks = [
    ...r.loads.map((x) => loadCheckRow(x, deps.today)),
    ...r.extra.map((l) => row({ title: `${l.loadNo ?? 'A load'} is not on the statement`, subtitle: 'the app counts it in this week', value: l.rate === null ? '—' : usdWhole(l.rate), valueSub: 'check', subTone: 'bad' })),
    row({ title: 'Fuel', subtitle: fuelOk ? `same as typed: ${r.fuel.billedGal.toFixed(1)} gal` : fuelBits.join(' · '), value: usdCents(r.fuel.billedUsd), valueSub: fuelOk ? 'same' : 'billed used', subTone: fuelOk ? 'ok' : 'muted' }),
    row({ title: 'Tolls', subtitle: tollOk ? 'same as typed' : `typed ${usdCents(r.appTollsUsd)} on these loads`, value: usdCents(r.tollsUsd), valueSub: tollOk ? 'same' : 'statement used', subTone: tollOk ? 'ok' : 'muted' }),
    ...(mileageRow ? [mileageRow] : []),
    row({ title: 'Company cut', subtitle: `the app assumes ${r.cutPercent.app}% until settled`, value: `${r.cutPercent.statement}%`, valueSub: cutOk ? 'same' : 'statement used', subTone: cutOk ? 'ok' : 'muted' }),
    row({
      title: 'Net profit',
      subtitle: [
        notOnIt > 0 ? `net pay − ${usdCents(notOnIt)} not on the statement (DEF, maintenance, one-offs)` : 'the net pay',
        s.advancesUsd > 0 ? `+ ${usdCents(s.advancesUsd)} advanced earlier` : '',
        r.extra.length ? `+ ${r.extra.length === 1 ? 'the load' : `the ${r.extra.length} loads`} not on it` : '',
      ].filter(Boolean).join(' '),
      value: m.netUsd === null ? '—' : usdCents(m.netUsd), subTone: 'muted',
    }),
  ];
  const apply: HTMLElement = row({
    title: 'Use as weekly costs for unsettled weeks', icon: 'plus',
    subtitle: 'insurance, IFTA, rental per week, fees and deposit, as estimates',
    onClick: () => {
      deps.costs.set(costsFromSettlement(s, deps.costs.get(), newId));
      toast(`Weekly costs set from settlement ${s.id}`, { type: 'success' });
    },
  });
  return h('div', { class: 'ns-settlement' },
    paid,
    rowGroup(checks, { heading: 'Statement vs what was typed' }),
    rowGroup([apply], { note: 'This week uses the statement: its rates, billed fuel, tolls and deductions replace what was typed and the weekly costs in Costs.' }));
}
