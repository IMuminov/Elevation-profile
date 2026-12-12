// The Money page (Week · Month · Costs): the loads of each week with what they paid and what was left, the months, the
// typed costs. It took over the Loads page (design review Part 8): the login, the refresh, the loads that expand in
// place and the mileage log live here. Every figure comes from `src/money/ledger.ts` through `model.ts`, so a load
// shows the same net here, on Today and in Trips. (`src/finance/` is the legacy Finance API mode, not this page.)
import '../styles/finance.css';
import '../styles/loads.css';
import { CHARTS, LOADS, LOADS_UI, MONEY_UI } from '../config';
import { columnsThatFit } from '../chart/chartLayout';
import type { Load } from '../loads/api';
import { loadAuth } from '../loads/auth';
import type { FuelView } from '../loads/fuelService';
import { isLive } from '../loads/live';
import type { RowCtx } from '../loads/loadView';
import { loginSection } from '../loads/loginView';
import { sharedMileage, type MileageStore } from '../loads/mileage';
import { createMileageCard } from '../loads/mileageCard';
import type { LoadsService } from '../loads/service';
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
import { rememberPlace } from './keepPlace';
import { costsView, openAddCost } from './costsView';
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

export interface MoneyPageDeps {
  showSettings(): void;
  /** The loads read from the bot (shared with Today and Trips). */
  service: LoadsService;
  /** "Show route on map": geocode the load's stops, set the map's waypoints and show the Map page. */
  onShowRoute(load: Load): void;
  fuel?: FuelView;
  costs?: CostStore;
  measured?: MeasuredStore;
  settlements?: SettlementStore;
  mileage?: MileageStore;
}
export interface MoneyPage {
  open(): void;
  close(): void;
  /** Shows the week of this load with the load opened (Today's "Open load"). */
  showLoad(id: string): void;
  /** Shows the week starting this Monday, scrolled to its pay statement when it has one (Today's "Pay statement differs"). */
  showWeek(monday: string): void;
}

type Seg = 'week' | 'month' | 'costs';
const NO_FUEL: FuelLookup = new Map();

function readFlag(key: string): boolean {
  try { return sessionStorage.getItem(key) === '1'; } catch { return false; }
}

export function mountMoneyPage(app: HTMLElement, deps: MoneyPageDeps): MoneyPage {
  const svc = deps.service;
  const costs = deps.costs ?? sharedCostStore();
  const measured = deps.measured ?? sharedMeasuredStore();
  const settlements = deps.settlements ?? sharedSettlements();
  const today = (): string => localDate(Date.now());

  const gear = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Settings', onclick: deps.showSettings }, icon('settings', 22));
  const add: HTMLElement = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Add a cost', onclick: () => openAddCost(costs, add, today()) }, icon('plus', 22));
  const refreshBtn = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Refresh', onclick: () => { warned = false; void svc.refresh(); } }, icon('refresh', 22));
  const page = createTitledPage({ page: 'money', title: 'Money', actions: [refreshBtn, add, gear] });
  const body = h('div', { class: 'ns-fin-body' });
  const status = h('p', { class: 'mn-status', role: 'status' });
  const seg = createSegmented<Seg>({
    items: [{ id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'costs', label: 'Costs' }],
    label: 'Money views', key: MONEY_UI.segmentKey, onChange: () => render(),
  });
  page.content.append(seg.el, body, status);
  app.append(page.el);
  const mileage = createMileageCard({
    store: deps.mileage ?? sharedMileage(), isOpen: readFlag(LOADS_UI.mileageOpenKey),
    onToggle: (open) => { try { sessionStorage.setItem(LOADS_UI.mileageOpenKey, open ? '1' : '0'); } catch { /* ignore */ } },
  });

  let loads: Load[] = [];
  let isOpen = false;
  let warned = false; // one toast per visit when the bot cannot be reached
  let selected: string | null = null; // the Monday of the chosen week; null = the current week
  let expandedId: string | null = null; // the load opened in place
  let wantLoad: string | null = null;
  let liveSig = '';
  let loginEl: HTMLElement | null = null;
  let loginNote = '';
  let poll = 0;
  let tick = 0;

  const fuelLookup = (): FuelLookup => deps.fuel?.lookup() ?? NO_FUEL;
  const inputs = () => ledgerInputs(fuelLookup(), costs.get(), (id) => measured.get(id), settledLookup(settlements.all(), loads));
  const model = (): MoneyModel => buildModel(loads, fuelLookup(), costs.get(), (id) => measured.get(id), Date.now(), settlements.all());
  const rail = (): boolean => !isCompact() && (page.el.clientWidth || window.innerWidth) >= MONEY_UI.splitMinWidth;
  const liveIds = (now: number): Set<string> => new Set(loads.filter((l) => isLive(l, now)).map((l) => l.id));

  /** What a load row needs: the money rules, the fuel estimate's state, and what its buttons do. A tap opens it in place. */
  function rowCtx(): RowCtx {
    const live = liveIds(Date.now());
    liveSig = [...live].sort().join(',');
    return {
      fuel: fuelLookup(), ledger: inputs(), fuelRecords: deps.fuel ? deps.fuel.lookupRecords() : new Map(),
      fuelState: (id) => deps.fuel?.state(id) ?? 'none',
      onFuelAction: (l, a) => (a === 'retry' ? deps.fuel?.retry(l.id) : deps.fuel?.recalculate(l.id)),
      live, expandedId,
      onShowRoute: (l) => deps.onShowRoute(l),
      onReceipt: (l, opener) => openLoadSheet(l, { inputs, costs, opener }),
      onTap: (l) => {
        expandedId = expandedId === l.id ? null : l.id;
        for (const bar of body.querySelectorAll<HTMLElement>('.load-bar')) {
          const open = bar.dataset.load === expandedId;
          bar.setAttribute('aria-expanded', String(open));
          const d = document.getElementById(bar.getAttribute('aria-controls') ?? '');
          if (d) d.hidden = !open;
        }
      },
    };
  }

  const skeleton = (): HTMLElement => h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your loads' }, h('span'), h('span'), h('span'));
  /** The Telegram login, built once per logged-out spell (it loads Telegram's script). */
  function login(note: string): HTMLElement {
    if (!loginEl || note !== loginNote) {
      loginNote = note;
      loginEl = loginSection(note, () => { render(); void svc.refresh(); });
    }
    return loginEl;
  }

  function weekSection(m: MoneyModel): HTMLElement {
    const wide = rail();
    if (wantLoad) {
      // "Open load" on Today: show the week that holds it
      selected = m.weeks.find((w) => w.loads.some((l) => l.id === wantLoad))?.key ?? selected;
      wantLoad = null;
    }
    const key = selected && m.weeks.some((w) => w.key === selected) ? selected : mondayOf(m.today);
    const index = Math.max(0, m.weeks.findIndex((w) => w.key === key));
    const entry = m.weeks[index]!;
    const wd: WeekViewDeps = {
      today: m.today, rows: rowCtx(), undated: m.undated,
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
    const w = (page.el.clientWidth || window.innerWidth) * (wide ? CHARTS.columnPaneShare : 1) - CHARTS.columnInsetPx;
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
    }), mileage.el);
  }

  /** What the body is drawn from, as far as the bot's service goes: a poll that changes none of it redraws nothing. */
  function bodyKey(): string {
    const st = svc.status();
    const auth = loadAuth() !== null;
    // with loads, only they matter; without, the phase and text pick the skeleton, the error or "No loads yet"
    return [seg.value(), auth, auth ? '' : st.loginNote, loads.length ? JSON.stringify(loads) : `${st.phase}:${st.text}`].join('\u0001');
  }
  let drawnKey = '';

  /** The status line and the refresh button: all a poll's "updating" / "updated" changes when the loads are the same. */
  function renderStatus(): void {
    const st = svc.status();
    const auth = loadAuth() !== null;
    refreshBtn.hidden = !auth;
    status.textContent = auth && seg.value() !== 'costs' && !(st.phase === 'error' && !loads.length) ? st.text : '';
  }

  /** Rebuilds the body, keeping the focused control and the scroll where they were. */
  function render(): void {
    const restore = rememberPlace(body);
    drawnKey = bodyKey();
    build();
    restore();
  }

  function build(): void {
    const v = seg.value();
    const st = svc.status();
    const auth = loadAuth() !== null;
    renderStatus();
    page.content.classList.toggle('is-wide', rail() && v === 'week');
    if (v === 'costs') return body.replaceChildren(costsView(costs, mileageRateOf(settlements.all())));
    if (!auth) return body.replaceChildren(login(st.loginNote));
    loginEl = null;
    if (!loads.length) {
      if (st.phase === 'error') {
        return body.replaceChildren(h('div', { class: 'fin-retry', role: 'alert' }, h('span', null, st.text), h('button', { type: 'button', class: 'fin-btn', onclick: () => void svc.refresh() }, 'Retry')));
      }
      if (st.phase !== 'updated') return body.replaceChildren(skeleton());
      return body.replaceChildren(h('p', { class: 'ns-note' }, 'No loads yet. Forward a load from the load board to your bot in Telegram.'));
    }
    const m = model();
    mileage.update(loads, Date.now());
    body.replaceChildren(v === 'week' ? weekSection(m) : monthSection(m));
  }

  const redraw = (): void => { if (isOpen) render(); };
  svc.subscribe(() => {
    loads = svc.current();
    const st = svc.status();
    if (isOpen && st.phase === 'error' && loads.length && !warned) { warned = true; toast('Could not update your loads. Showing what is saved.', { type: 'error' }); }
    if (!isOpen) return;
    // a poll emits "updating" then "updated": unless the loads (or the empty state) changed, only the status line moves
    if (bodyKey() === drawnKey) renderStatus();
    else render();
  });
  costs.subscribe(redraw);
  measured.subscribe(redraw);
  settlements.subscribe(redraw);
  deps.fuel?.subscribe(redraw);
  // a resize redraws when the layout flips or the chart fits a different number of columns (each one a tap target)
  const shape = (): string => `${rail()}:${chartColumns(rail())}:${chartColumns(false)}`;
  let wasShape = shape();
  window.addEventListener('resize', () => { if (shape() !== wasShape) { wasShape = shape(); redraw(); } });
  // which load is live changes with the clock: re-check on a timer and when the app comes back, redraw only on a change
  const checkLive = (): void => {
    if (!isOpen || document.visibilityState !== 'visible' || !loads.length) return;
    if ([...liveIds(Date.now())].sort().join(',') !== liveSig) render();
  };
  const onVisible = (): void => {
    if (!isOpen || document.visibilityState !== 'visible' || !loadAuth()) return;
    checkLive();
    // the poll, the app coming back: skip it when Today (or a poll) read the bot moments ago
    void svc.refreshIfStale(LOADS.refreshMinGapMs);
  };
  document.addEventListener('visibilitychange', onVisible);

  return {
    open() {
      isOpen = true;
      warned = false;
      loads = svc.current();
      page.open();
      render();
      void svc.refreshIfStale(LOADS.refreshMinGapMs); // a Today → Money switch does not read twice
      window.clearInterval(poll);
      poll = window.setInterval(onVisible, LOADS.pollMs);
      window.clearInterval(tick);
      tick = window.setInterval(checkLive, LOADS_UI.liveTickMs);
    },
    close() { isOpen = false; page.close(); window.clearInterval(poll); window.clearInterval(tick); },
    showLoad(id) {
      wantLoad = id;
      expandedId = id;
      if (seg.value() !== 'week') seg.set('week', true);
      else redraw();
      window.setTimeout(() => body.querySelector<HTMLElement>(`[data-load="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' }), 0);
    },
    showWeek(monday) {
      selected = monday;
      if (seg.value() !== 'week') seg.set('week', true);
      else redraw();
      window.setTimeout(() => body.querySelector<HTMLElement>('.ns-settlement')?.scrollIntoView({ block: 'start' }), 0);
    },
  };
}
