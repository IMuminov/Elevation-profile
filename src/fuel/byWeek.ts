// The Fuel page's "By week" view: the same week cards as Loads, with the week's fuel as the big number.
import { LOADS_UI } from '../config';
import type { Load } from '../loads/api';
import { miles, money, routeTitle } from '../loads/format';
import type { FuelRecord } from '../loads/fuelRecord';
import { weekCard, type WeekView } from '../loads/weekCard';
import { groupByWeek, todayKey } from '../loads/weeks';
import { h } from '../ui/dom';
import { weekFuel } from './weekStats';

export interface ByWeekInput {
  loads: readonly Load[];
  records: ReadonlyMap<string, FuelRecord>;
  now: number;
  /** The login screen lives on Loads: say so when there is nothing to group. */
  loggedIn: boolean;
  openLoads(): void;
}

const savedDay = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

function readOpen(): Record<string, boolean> {
  try { return JSON.parse(sessionStorage.getItem(LOADS_UI.fuelWeekOpenKey) ?? '{}') as Record<string, boolean>; } catch { return {}; }
}

/** Week cards for the saved estimates. The returned element is replaced on every render. */
export function renderByWeek(inp: ByWeekInput): HTMLElement {
  if (!inp.loads.length) {
    return h('section', { class: 'fp-card fp-empty', 'aria-label': 'Fuel by week' },
      h('p', null, inp.loggedIn ? 'No loads yet. Forward a load to your bot and its fuel estimate will show here.' : 'Log in on the Loads page to see fuel by week.'),
      h('button', { type: 'button', class: 'fin-btn', onclick: inp.openLoads }, 'Open Loads'));
  }
  const weeks = groupByWeek(inp.loads, inp.records, inp.now);
  const open = readOpen();
  const today = todayKey(inp.now);
  const view = (rowOf: (l: Load) => HTMLElement): WeekView => ({
    idPrefix: 'fuelweek',
    big: (w) => { const f = weekFuel(w, inp.records); return { value: f.costUsd === null ? '—' : money(Math.round(f.costUsd)), label: ' weekly fuel' }; },
    line: (w) => {
      const f = weekFuel(w, inp.records);
      const n = w.loads.length;
      const head = [`${n} load${n === 1 ? '' : 's'}`, miles(f.estimated ? f.miles : w.miles)];
      if (!f.estimated) return [...head, 'no estimate yet'].join(' · ');
      return [...head, `${Math.round(f.gallons).toLocaleString('en-US')} gal`, ...(f.mpg ? [`${f.mpg.toFixed(1)} mpg`] : [])].join(' · ');
    },
    row: rowOf,
  });
  const row = (l: Load): HTMLElement => {
    const r = inp.records.get(l.id);
    const when = r ? savedDay(r.calculatedAt) : '';
    return h('article', { class: 'load-item fuel-load', 'aria-label': routeTitle(l).replace('→', 'to') },
      h('div', { class: 'load-bar fuel-row' },
        h('span', { class: 'load-main' }, h('span', { class: 'load-route' }, routeTitle(l)),
          h('span', { class: 'load-times' }, r ? `${Math.round(r.gallons)} gal · ${r.mpg.toFixed(1)} mpg${when ? ` · saved ${when}` : ''}` : 'No estimate yet')),
        r && r.costUsd !== null ? h('strong', { class: 'load-rate' }, money(Math.round(r.costUsd))) : h('span', { class: 'load-rate load-norate' }, r ? 'No price' : '—')));
  };
  const cards = weeks.map((w) => weekCard(w, {
    fuel: inp.records, fuelRecords: inp.records, fuelState: () => 'none', onFuelAction: () => undefined, live: new Set(), rail: false,
    expandedId: null, selectedId: null, onTap: () => undefined, onShowRoute: () => undefined,
    today, view: view(row),
    isOpen: (k) => open[k ?? 'undated'] ?? (w.hasLive || k === today),
    onToggle: (k, o) => { open[k ?? 'undated'] = o; try { sessionStorage.setItem(LOADS_UI.fuelWeekOpenKey, JSON.stringify(open)); } catch { /* ignore */ } },
  }));
  return h('div', { class: 'fp-weeks-list' }, cards);
}
