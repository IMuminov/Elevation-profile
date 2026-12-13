// The load sheet: one load's net as a waterfall (gross − company − fuel − tolls = net), then per mile and per hour.
import { LOADS_UI } from '../config';
import type { Load } from '../loads/api';
import { routeTitle, timesLine } from '../loads/format';
import type { CostStore } from '../money/costs';
import { loadMoney, type LedgerInputs, type LoadMoney } from '../money/ledger';
import { loadRates, usdCents } from '../money/summary';
import { loadWaterfall, type WaterfallId } from '../money/waterfall';
import { waterfallChart } from '../chart/waterfall';
import { h } from '../ui/dom';
import { infoRow } from '../ui/infoSheet';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { formElement } from './formSheet';

export const NET_EXPLANATION: readonly string[] = [
  'Net is what the load paid (the gross), minus the company\'s cut, minus the diesel burned from arriving at the shipper to leaving the receiver, minus the tolls.',
  'Fuel comes from the fill-ups around the trip: the gallons and dollars between two full fill-ups are shared over the trips and the time between loads in that stretch, by their miles. Fuel since the last full fill-up is an estimate until the next one. A load with no fuel yet shows "fuel pending" and no net: missing fuel is never counted as $0.',
  'A week\'s net is the paycheck: the gross, minus the company\'s cut, the fuel bought that week, the tolls, your fixed weekly costs for the days so far, the carrier\'s truck mileage charge (the newest statement\'s rate × the week\'s loaded + empty miles), the maintenance reserve for those miles and the costs added by hand dated in that week.',
  'Once the carrier\'s pay settlement for a week arrives, it supersedes what was typed: each load\'s rate and the company\'s share as paid, the tolls, the fuel deducted and the other deductions (instead of your weekly costs). Maintenance (on the truck miles the statement charged) and the costs added by hand are not on the statement and still count.',
];

export interface LoadSheetDeps {
  /** The ledger's inputs as they are now (typed costs, saved estimates, measured fuel). */
  inputs(): LedgerInputs;
  costs: CostStore;
  opener?: HTMLElement | null;
}

const tile = (label: string, value: string): HTMLElement => h('div', { class: 'ns-tile' }, h('span', { class: 'ns-tile-l' }, label), h('span', { class: 'ns-tile-v' }, value));

/** The sub line of each step: where its figure comes from (typed, measured, the statement). */
function notes(l: Load, m: LoadMoney): Partial<Record<WaterfallId, string>> {
  const gal = m.fuelGal !== null ? `${m.fuelGal.toFixed(1)} gal` : undefined;
  if (m.settlementId) {
    const typed = typeof l.typedRate === 'number' && l.typedRate !== m.grossUsd ? `typed ${usdCents(l.typedRate)}` : undefined;
    return {
      gross: typed ? `${typed} · settlement ${m.settlementId}` : `settlement ${m.settlementId}`, cut: 'as paid',
      fuel: m.fuelUsd === null ? 'fuel pending' : `from the fill-ups${gal ? `, ${gal}` : ''}`, tolls: 'from the statement',
    };
  }
  return {
    gross: l.rate === null ? 'No rate in the message' : undefined,
    fuel: m.fuelUsd === null ? 'fuel pending' : gal,
    tolls: m.tollsUsd ? undefined : 'you enter these',
    net: m.netUsd === null && m.grossUsd !== null ? 'fuel pending' : undefined,
  };
}

/** Gross − company − fuel − tolls = net as a waterfall (G2), with the tolls editor under it (not on a settled load). */
function receipt(l: Load, m: LoadMoney, deps: LoadSheetDeps): HTMLElement[] {
  const cut = deps.inputs().cutPercent ?? LOADS_UI.companyCutPercent;
  const n = notes(l, m);
  const chart = waterfallChart({ rows: loadWaterfall(m, m.settlementId ? 'Company' : `Company ${cut}%`), format: usdCents, step: 0.01, note: (r) => n[r.id] });
  if (m.settlementId) return [chart];
  let editor: HTMLElement | null = null;
  const tollsRow = row({
    title: 'Tolls on this load', value: m.tollsUsd ? usdCents(m.tollsUsd) : 'Add',
    onClick: () => {
      if (editor) { editor.remove(); editor = null; return; }
      const c = deps.costs.get();
      editor = h('div', { class: 'ns-inline-edit' }, formElement(
        [{ id: 'tolls', label: 'Tolls paid on this load ($)', kind: 'usd', value: m.tollsUsd ? String(m.tollsUsd) : '' }], 'Save',
        (v) => {
          const next = { ...c.tolls };
          if (typeof v.tolls === 'number' && v.tolls > 0) next[l.id] = v.tolls; else delete next[l.id];
          deps.costs.set({ ...c, tolls: next }); // the sheet redraws from the store
        }));
      tollsRow.after(editor);
      editor.querySelector<HTMLInputElement>('input')?.focus();
    },
  });
  return [chart, rowGroup([tollsRow])];
}

/** Opens the load sheet; it redraws when the typed costs change. */
export function openLoadSheet(l: Load, deps: LoadSheetDeps): void {
  const build = (): HTMLElement => {
    const m = loadMoney(l, deps.inputs());
    const rates = loadRates(l, m);
    return h('div', { class: 'ns-load-sheet' },
      h('p', { class: 'ns-note' }, timesLine(l)),
      ...receipt(l, m, deps),
      h('div', { class: 'ns-tiles' },
        tile('Net per mile', rates.perMile === null ? '—' : usdCents(rates.perMile)),
        tile('Net per hour', rates.perHour === null ? '—' : usdCents(rates.perHour))),
      rowGroup([infoRow(NET_EXPLANATION, 'How net is worked out')]));
  };
  const sheet = openSheet({ title: routeTitle(l), content: build(), opener: deps.opener, onClose: () => unsub() });
  function redraw(): void { sheet.body.replaceChildren(build()); sheet.body.querySelector<HTMLElement>('.ns-row-btn')?.focus(); }
  const unsub = deps.costs.subscribe(redraw);
}
