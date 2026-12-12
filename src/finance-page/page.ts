// The Finance page (money: Week · Month · Costs). Not `src/finance/`: that folder is the legacy Finance API mode.
// Every figure comes from `src/money/ledger.ts` through `model.ts`, so a load shows the same net here, on Loads and in Trips.
import { CHARTS, MONEY_UI } from '../config';
import { columnsThatFit } from '../chart/chartLayout';
import type { Load } from '../loads/api';
import { loadAuth } from '../loads/auth';
import type { FuelView } from '../loads/fuelService';
import { localDate, mondayOf, type FuelLookup } from '../loads/weeks';
import { sharedCostStore, type CostStore } from '../money/costs';
import { sharedMeasuredStore, type MeasuredStore } from '../money/measured';
import { ledgerInputs } from '../money/ledger';
import { monthLabel } from '../money/months';
import { isCompact } from '../ui/compact';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { createSegmented } from '../ui/segmented';
import { toast } from '../ui/toast';
import { createTitledPage } from '../ui/titledPage';
import { costsView } from './costsView';
import { openFormSheet } from './formSheet';
import { openLoadSheet } from './loadSheet';
import { buildModel, type MoneyModel } from './model';
import { monthDetail, monthsList } from './monthView';
import { monthNetChart, weekNetChart } from './netChart';
import { monthRateChart } from './rateChart';
import { weekDetail, weekRow, weekStepper, type WeekViewDeps } from './weekView';
import { settlementSection } from './settlementView';
import { sharedSettlements, type SettlementStore } from '../money/settlement';
import { mileageRateOf, settledLookup } from '../money/settled';
import { sharedFillups } from '../fuel/fillupStore';

export interface FinancePageDeps {
  showSettings(): void;
  showLoads(): void;
  /** The saved loads (fetching them first when this device has none yet). */
  loads(): Promise<Load[]>;
  /** Reads the bot now; true when it answered. */
  sync(): Promise<boolean>;
  fuel?: FuelView;
  costs?: CostStore;
  measured?: MeasuredStore;
  settlements?: SettlementStore;
}

type Seg = 'week' | 'month' | 'costs';
const NO_FUEL: FuelLookup = new Map();

export function mountFinancePage(app: HTMLElement, deps: FinancePageDeps): { open(): void; close(): void } {
  const costs = deps.costs ?? sharedCostStore();
  const measured = deps.measured ?? sharedMeasuredStore();
  const settlements = deps.settlements ?? sharedSettlements();
  const today = (): string => localDate(Date.now());

  const gear = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Settings', onclick: deps.showSettings }, icon('settings', 22));
  const add: HTMLElement = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Add a cost', onclick: () => addCost(add) }, icon('plus', 22));
  const page = createTitledPage({ page: 'finance', title: 'Finance', actions: [add, gear] });
  const body = h('div', { class: 'ns-fin-body' });
  const seg = createSegmented<Seg>({
    items: [{ id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'costs', label: 'Costs' }],
    label: 'Finance views', key: MONEY_UI.segmentKey, onChange: () => render(),
  });
  page.content.append(seg.el, body);
  app.append(page.el);

  let loads: Load[] = [];
  let loaded = false;
  let isOpen = false;
  let selected: string | null = null; // the Monday of the chosen week; null = the current week

  const inputs = () => ledgerInputs(deps.fuel?.lookup() ?? NO_FUEL, costs.get(), (id) => measured.get(id), settledLookup(settlements.all(), loads));
  const model = (): MoneyModel => buildModel(loads, deps.fuel?.lookup() ?? NO_FUEL, costs.get(), (id) => measured.get(id), Date.now(), settlements.all());
  const rail = (): boolean => !isCompact() && (page.el.clientWidth || window.innerWidth) >= MONEY_UI.splitMinWidth;

  function addCost(opener: HTMLElement): void {
    openFormSheet({
      title: 'Add a cost', opener, submitLabel: 'Add',
      fields: [
        { id: 'name', label: 'What was it', kind: 'text', required: true, hint: 'For example: Tire repair, Lumper fee' },
        { id: 'amount', label: 'Amount ($)', kind: 'usd', required: true },
        { id: 'date', label: 'Date', kind: 'date', value: today() },
      ],
      onSubmit: (v) => {
        const c = costs.get();
        costs.set({ ...c, oneOffs: [...c.oneOffs, { id: `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: String(v.name), usd: Number(v.amount ?? 0), date: String(v.date) }] });
      },
    });
  }

  const skeleton = (): HTMLElement => h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your loads' }, h('span'), h('span'), h('span'));
  const loggedOut = (): HTMLElement => h('section', { class: 'ns-empty' },
    h('p', {}, 'Log in on the Loads page to see your money.'),
    h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: deps.showLoads }, 'Open Loads'));

  function weekSection(m: MoneyModel): HTMLElement {
    const wide = rail();
    const key = selected && m.weeks.some((w) => w.key === selected) ? selected : mondayOf(m.today);
    const index = Math.max(0, m.weeks.findIndex((w) => w.key === key));
    const entry = m.weeks[index]!;
    const wd: WeekViewDeps = {
      today: m.today, openLoad: (l, opener) => openLoadSheet(l, { inputs, costs, opener }),
      extra: (w) => {
        const s = settlements.all().find((x) => mondayOf(x.periodStart) === w.key);
        return s ? settlementSection(s, w, { today: m.today, loads, fillups: sharedFillups().all(), costs }) : null;
      },
    };
    // after a redraw, focus goes back to what chose the week (a chart column or a list row)
    const pick = (i: number, refocus?: string): void => {
      selected = m.weeks[i]!.key;
      render();
      if (refocus) body.querySelector<HTMLElement>(`${refocus}[aria-current="true"]`)?.focus();
    };
    const chart = weekNetChart(m.weeks, index, m.today, chartColumns(wide), (i) => pick(i, '.viz-col'));
    if (!wide) return h('div', { class: 'ns-week-wrap' }, chart, weekStepper(m.weeks, index, m.today, pick), weekDetail(entry, wd));
    const list = h('div', { class: 'ns-list ns-weeks-list', role: 'group', 'aria-label': 'Weeks' },
      ...m.weeks.map((w, i) => weekRow(w, m.today, i === index, () => pick(i, '.ns-weeks-list .ns-row'))));
    return h('div', { class: 'ns-split' }, h('div', { class: 'ns-split-master' }, list), h('div', { class: 'ns-split-detail' }, chart, weekDetail(entry, wd)));
  }

  /** How many week columns fit: the detail pane on a wide screen, else the page (less its padding). */
  function chartColumns(wide: boolean): number {
    const w = (page.el.clientWidth || window.innerWidth) * (wide ? 0.6 : 1) - 56;
    return columnsThatFit(w, CHARTS.columnMinPx, CHARTS.minColumns, CHARTS.maxColumns);
  }

  function monthSection(m: MoneyModel): HTMLElement {
    const openWeek = (monday: string): void => { selected = monday; seg.set('week', true); };
    const chart = m.months.length ? monthNetChart(m.months, m.today, chartColumns(false), openWeek) : null;
    return h('div', { class: 'ns-month-wrap' }, chart, monthsList(m.months, {
      today: m.today,
      openMonth: (mo) => page.stack.push({
        title: monthLabel(mo.key), backLabel: 'Month',
        content: monthDetail(mo, m.today, (monday) => { page.stack.pop(); openWeek(monday); }, monthRateChart(mo.key, m.weeks)),
      }),
    }));
  }

  function render(): void {
    page.content.classList.toggle('is-wide', rail() && seg.value() === 'week');
    const v = seg.value();
    if (v === 'costs') return body.replaceChildren(costsView(costs, mileageRateOf(settlements.all())));
    if (!loadAuth()) return body.replaceChildren(loggedOut());
    if (!loaded) return body.replaceChildren(skeleton());
    if (!loads.length) return body.replaceChildren(h('p', { class: 'ns-note' }, 'No loads yet. Forward a load from the load board to your bot in Telegram.'));
    const m = model();
    body.replaceChildren(v === 'week' ? weekSection(m) : monthSection(m));
  }

  async function refresh(): Promise<void> {
    if (loadAuth()) {
      try { if (!(await deps.sync())) toast('Could not update your loads. Showing what is saved.', { type: 'error' }); } catch { /* shown below */ }
    }
    try { loads = await deps.loads(); } catch { toast('Your loads could not be read', { type: 'error' }); }
    loaded = true;
    if (isOpen) render();
  }

  const redraw = (): void => { if (isOpen) render(); };
  costs.subscribe(redraw);
  measured.subscribe(redraw);
  settlements.subscribe(redraw);
  deps.fuel?.subscribe(redraw);
  let wasRail = rail();
  window.addEventListener('resize', () => { if (rail() !== wasRail) { wasRail = rail(); redraw(); } });

  return {
    open() { isOpen = true; page.open(); render(); void refresh(); },
    close() { isOpen = false; page.close(); },
  };
}
