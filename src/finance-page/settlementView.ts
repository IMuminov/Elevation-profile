// Finance → Week, a week the carrier has settled: what the statement paid, then the statement checked against the app
// (loads, fuel, tolls, the company cut, the net), and one row that copies its deductions into Finance → Costs.
import type { Load } from '../loads/api';
import { weekLabel } from '../loads/weeks';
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
const diff = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${usdCents(Math.abs(n))}`;
const newId = (): string => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function loadCheckRow(c: LoadCheck, today: string): HTMLElement {
  const s = c.statement;
  const bits: string[] = [];
  if (!c.load) bits.push('not in the app');
  else {
    if (c.grossDiffUsd === null) bits.push('no rate in the app');
    else if (c.grossDiffUsd !== 0) bits.push(`app rate ${usdWhole(s.grossUsd + c.grossDiffUsd)} (${diff(c.grossDiffUsd)})`);
    if (!c.sameWeek) bits.push(c.appWeek ? `counted in ${weekLabel(c.appWeek, today).range || weekLabel(c.appWeek, today).name} here` : 'undated here');
    const dh = c.load.miles.deadhead;
    if (s.emptyMiles > 0 || (dh ?? 0) > 0) bits.push(`empty ${Math.round(s.emptyMiles)} mi${dh != null ? ` (app ${Math.round(dh)})` : ''}`);
  }
  const ok = c.load !== null && c.grossDiffUsd === 0 && c.sameWeek;
  return row({
    title: `${s.loadNo} · ${s.from} → ${s.to}`, subtitle: bits.length ? bits.join(' · ') : 'matches the app',
    value: usdWhole(s.grossUsd), valueSub: ok ? 'matches' : 'check', subTone: ok ? 'ok' : 'bad',
  });
}

/** Everything printed on the statement, in a sheet. */
function statementSheet(s: Settlement, opener: HTMLElement): void {
  const content = h('div', { class: 'ns-load-sheet' },
    h('p', { class: 'ns-note' }, `Pay week ${shortDate(s.periodStart)} – ${shortDate(s.periodEnd)} · statement ${shortDate(s.statementDate)} · check ${shortDate(s.checkDate)} · ${s.tariffPercent}% of gross`),
    rowGroup(s.loads.map((l) => row({
      title: `${l.loadNo} · ${l.from} → ${l.to}`, subtitle: `picked up ${shortDate(l.pickupDate)} · ${usdWhole(l.grossUsd)} gross · ${l.emptyMiles} empty mi`, value: usdCents(l.paidUsd),
    })), { heading: 'Earnings' }),
    rowGroup(s.deductions.map((d) => row({ title: deductionName(d), subtitle: d.description && d.type !== d.description ? d.type : undefined, value: minus(d.usd) })), { heading: 'Deductions' }),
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
  if (r.fuel.missing.length) fuelBits.push(`no fill-up for ${r.fuel.missing.map((m) => `${shortDate(m.date)} (${m.gallons} gal)`).join(', ')}`);
  for (const p of r.fuel.priceDiffs) fuelBits.push(`${shortDate(p.date)}: app ${usdCents(p.appUsd)}, billed ${usdCents(p.billedUsd)}`);
  const fuelOk = !fuelBits.length;
  const tollOk = Math.abs(r.appTollsUsd - r.tollsUsd) < 0.01;
  const cutOk = r.cutPercent.app === r.cutPercent.statement;
  const appNet = e.money.netUsd;
  const checks = [
    ...r.loads.map((x) => loadCheckRow(x, deps.today)),
    ...r.extra.map((l) => row({ title: `${l.loadNo ?? 'A load'} is not on the statement`, subtitle: 'the app counts it in this week', value: l.rate === null ? '—' : usdWhole(l.rate), valueSub: 'check', subTone: 'bad' })),
    row({ title: 'Fuel', subtitle: fuelOk ? `app ${usdCents(r.fuel.appUsd)} for ${r.fuel.appGal.toFixed(1)} gal` : fuelBits.join(' · '), value: usdCents(r.fuel.billedUsd), valueSub: fuelOk ? 'matches' : 'check', subTone: fuelOk ? 'ok' : 'bad' }),
    row({ title: 'Tolls', subtitle: `app ${usdCents(r.appTollsUsd)} typed on these loads`, value: usdCents(r.tollsUsd), valueSub: tollOk ? 'matches' : 'check', subTone: tollOk ? 'ok' : 'bad' }),
    row({ title: 'Company cut', subtitle: `app ${r.cutPercent.app}%`, value: `${r.cutPercent.statement}%`, valueSub: cutOk ? 'matches' : 'check', subTone: cutOk ? 'ok' : 'bad' }),
    row({
      title: 'Net', subtitle: appNet === null ? 'the app has no net for this week yet' : `app ${usdCents(appNet)} (it also takes off DEF and maintenance)`,
      value: usdCents(s.netPayUsd), valueSub: appNet === null ? undefined : diff(appNet - s.netPayUsd), subTone: 'muted',
    }),
  ];
  const apply: HTMLElement = row({
    title: 'Use these deductions in Costs', icon: 'plus',
    subtitle: 'insurance, IFTA, rental per week, fees, deposit, truck mileage and these loads\' tolls',
    onClick: () => {
      deps.costs.set(costsFromSettlement(s, deps.costs.get(), deps.loads, newId));
      toast(`Costs updated from settlement ${s.id}`, { type: 'success' });
    },
  });
  return h('div', { class: 'ns-settlement' },
    paid,
    rowGroup(checks, { heading: 'Checked against the app' }),
    rowGroup([apply], { note: 'The statement goes by pickup date; the app counts a load in the week it is delivered.' }));
}
