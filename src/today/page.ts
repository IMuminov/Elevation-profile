// The Today page (design Part 7): the live load, the week so far, and what needs attention. The opening page.
// It reads the loads service: logged out it asks for the login, a failed read shows and toasts, and while it is open it
// re-reads the bot (on open, on a poll, on coming back to the app). Parts are rebuilt only when what they show changes.
import '../styles/today.css';
import { LOADS, LOADS_UI, TODAY_UI } from '../config';
import { buildModel, type MoneyModel } from '../finance-page/model';
import type { Load } from '../loads/api';
import type { FuelNow } from '../fuel/page';
import type { FuelView } from '../loads/fuelService';
import type { LoadsService } from '../loads/service';
import { localDate, mondayOf } from '../loads/weeks';
import type { FuelRecord } from '../loads/fuelRecord';
import { sharedFillups } from '../fuel/fillupStore';
import { sharedCostStore } from '../money/costs';
import { reconcile } from '../money/reconcile';
import { sharedFx } from '../money/fx';
import { loadMoney } from '../money/ledger';
import { fuelPlanOf } from '../work/tripMoney';
import { sharedSettlements } from '../money/settlement';
import { stopInstant } from '../loads/time';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row, rowGroup } from '../ui/listRow';
import { createTitledPage } from '../ui/titledPage';
import { toast } from '../ui/toast';
import { needsAttention, noTapItems, statementDiffCount, type AttentionItem } from './attention';
import type { WorkService } from '../work/service';
import { createCounters, type Counters } from './counters';
import { createCurrencyChoice } from './currency';
import { extrapolateAlong, liveEarnings } from './earnings';
import { liveCardModel, type LiveCardModel } from './liveCard';
import { createSlot } from './slot';
import { attentionTarget, failureToast, todayView } from './state';
import { attentionKey, attentionView, liveCardKey, liveCardView, setMeter, stateView, weekKey, weekView, type LiveCardParts } from './view';
import { tripDistance } from '../live/tripDistance';

export interface TodayPageDeps {
  store: Store;
  /** The loads the bot saved, shared with Money and Trips (the login lives on Money). */
  service: Pick<LoadsService, 'current' | 'status' | 'refresh' | 'refreshIfStale' | 'subscribe'>;
  fuel?: FuelView;
  /** Money, where the loads and the login are. */
  showMoney(): void;
  /** Money with this load's week showing and the load opened. */
  openLoad(id: string): void;
  /** Money with this pay week (Monday) showing, scrolled to its pay statement. */
  openWeek(monday: string): void;
  /** The load's route on the Map ("Show route on map" on Money). */
  openRoute(load: Load): void;
  showSettings(): void;
  /** The current route's fuel cards (they were Fuel · Now); loaded when the row is tapped. */
  fuelNow?(): Promise<FuelNow>;
  /** The app's one work model (`work/service.ts`), read once logged in: the "no Delivered tap" rows (Part 11). */
  work?(): Promise<Pick<WorkService, 'get' | 'subscribe'>>;
  now?(): number;
}


export function mountTodayPage(app: HTMLElement, deps: TodayPageDeps): { open(): void; close(): void } {
  const now = (): number => (deps.now ?? Date.now)();
  const svc = deps.service;
  const gear = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Settings', onclick: deps.showSettings }, icon('settings', 22));
  const page = createTitledPage({ page: 'today', title: 'Today', actions: [gear] });
  page.content.classList.add('td-content');
  // fixed places, each rebuilt only on a change: the state (login / loading / error / stale note), then two columns
  // that sit side by side on a wide page (src/styles/today.css)
  const stateSlot = createSlot();
  const liveSlot = createSlot();
  const weekSlot = createSlot();
  const attentionSlot = createSlot();

  // the current route's fuel: built by the Trips chunk, shown here as a pushed screen
  let nowOpening = false;
  const openFuelNow = (): void => {
    if (!deps.fuelNow || nowOpening) return;
    nowOpening = true;
    deps.fuelNow().then((fnow) => {
      const sub = (title: string, content: Node): void => page.stack.push({ title, backLabel: 'Fuel now', content: h('div', { class: 'ns-content fp-pushed fp-nowscreen' }, content) });
      fnow.attach(sub);
      fnow.setActive(true);
      page.stack.push({ title: 'Fuel now', backLabel: 'Today', content: h('div', { class: 'ns-content fp-pushed fp-nowscreen' }, fnow.el), onClose: () => fnow.setActive(false) });
    }, () => toast('Fuel now could not load', { type: 'error' })).finally(() => { nowOpening = false; });
  };
  const routeGroup = deps.fuelNow
    ? rowGroup([row({ title: 'Fuel now', subtitle: 'Fuel, cost and MPG of the route on the map', icon: 'fuelPump', onClick: openFuelNow })], { heading: 'Current route' })
    : null;
  const main = h('div', { class: 'td-col td-col-main' }, liveSlot.el, weekSlot.el);
  const side = h('div', { class: 'td-col td-col-side' }, attentionSlot.el, routeGroup);
  const body = h('div', { class: 'td-body' }, stateSlot.el, main, side);
  page.content.append(body);
  app.append(page.el);

  let isOpen = false;
  let warned = false; // one toast per visit while the bot cannot be read
  let timer = 0;
  let counterTimer = 0;
  let poll = 0;
  let card: LiveCardParts | null = null;
  // the card's load as last drawn, its miles (as Money counts them) and whether the tracker follows it
  let shown: { load: Load; miles: number | null; tracked: boolean } | null = null;
  // what the live counters read 10×/s; set by render() while a live load with a rate is on the card
  let live: { load: Load; fuelUsd: number | null; miles: number | null; counters: Counters; meter: HTMLElement | null; line: HTMLElement; tracked: boolean } | null = null;
  let counters: Counters | null = null;
  // the tracker's last update and when it came (to move on smoothly between updates); the furthest distance shown, per load
  let lastProgress: unknown = null;
  let lastProgressAt = 0;
  const shownAlong = new Map<string, number>();
  // the counters' currency: US dollars or Uzbek so'm (the choice is kept on this device)
  const fx = sharedFx();
  const currency = createCurrencyChoice(fx, () => tickCounters());
  fx.subscribe(() => tickCounters());

  const track = (c: LiveCardModel | null): { alongM: number; totalM: number } | null => {
    const s = deps.store.get();
    if (!c || s.liveMode === 'off' || s.routeSource.kind !== 'load' || s.routeSource.loadId !== c.load.id) return null;
    if (!s.progress || !s.profile) return null;
    // after automatic reroutes: the planned trip length, done = that minus the miles left on the current route
    return tripDistance(s.tripPlannedM, s.profile.stats.totalDistance, s.progress.distanceAlong);
  };
  const loadById = (id: string): Load | undefined => svc.current().find((l) => l.id === id);
  // the work model: asked for once, when there are loads to show; until it is there, no "no Delivered tap" rows
  let work: Pick<WorkService, 'get' | 'subscribe'> | null = null;
  let workAsked = false;
  const askWork = (): void => {
    if (workAsked || !deps.work) return;
    workAsked = true;
    void deps.work().then((w) => { work = w; w.subscribe(() => render()); render(); }).catch(() => undefined);
  };

  function statementDiffs(loads: Load[], m: MoneyModel): Map<string, number> {
    const out = new Map<string, number>();
    const fillups = sharedFillups().all();
    const costs = sharedCostStore().get();
    for (const s of sharedSettlements().all()) {
      const key = mondayOf(s.periodStart);
      const n = statementDiffCount(reconcile(s, loads, fillups, costs, m.weeks.find((w) => w.key === key)?.loads ?? []));
      if (n > 0) out.set(key, n);
    }
    return out;
  }

  const openAttention = (it: AttentionItem): void => {
    const to = attentionTarget(it);
    if (to?.kind === 'load') deps.openLoad(to.id);
    else if (to?.kind === 'week') deps.openWeek(to.monday);
    else deps.showMoney();
  };

  function render(): void {
    if (!isOpen) return;
    const st = svc.status();
    const loads = svc.current();
    const view = todayView(st, loads.length);
    // Fuel now is about the route on the map, not the bot: it stays reachable logged out or while the bot is down
    main.hidden = attentionSlot.el.hidden = view !== 'ready';
    if (view !== 'ready') {
      live = null;
      stateSlot.show(`${view}|${st.text}|${st.loginNote}`, () => stateView(view, st, { showMoney: deps.showMoney, retry: () => void svc.refresh() }));
      return;
    }
    // saved loads but the last read failed: say so above them (the toast said it too)
    stateSlot.show(st.phase === 'error' ? `stale|${st.text}` : '', () => (st.phase === 'error' ? h('p', { class: 'ns-note td-stale', role: 'status' }, st.text) : null));

    const t = now();
    const records = deps.fuel ? deps.fuel.lookupRecords() : new Map<string, FuelRecord>();
    const m = buildModel(loads, { fillups: sharedFillups().all(), estimates: records }, sharedCostStore().get(), t, sharedSettlements().all());
    const milesOf = (l: Load): number | null => loadMoney(l, m.inputs).loadedMiles;
    const base = liveCardModel(loads, t, null);
    const model = base ? liveCardModel(loads, t, track(base), milesOf) : null;
    const counting = model?.state === 'live' && !!model.load.rate;
    liveSlot.show(liveCardKey(model, counting), () => {
      counters = counting ? createCounters() : null;
      if (!model) { card = null; return h('p', { class: 'ns-note td-none' }, 'No live or upcoming load.'); }
      const id = model.load.id;
      card = liveCardView(model, {
        counters, currency: () => currency.button(),
        openLoad: () => deps.openLoad(id),
        openRoute: () => { const l = loadById(id); if (l) deps.openRoute(l); },
      });
      return card.el;
    });
    if (card && model) {
      if (card.line.textContent !== model.line) card.line.textContent = model.line;
      if (model.fraction !== null) setMeter(card.meter, model.fraction);
    }
    shown = model ? { load: model.load, miles: milesOf(model.load), tracked: model.fraction !== null } : null;
    live = card && counters && model
      // the counters run the trip's fuel plan (the saved estimate) along the route; its measured fuel comes with fill-ups
      ? { load: model.load, fuelUsd: fuelPlanOf(records.get(model.load.id))?.usd ?? null, miles: milesOf(model.load), counters, meter: card.meter, line: card.line, tracked: model.fraction !== null }
      : null;
    tickCounters();

    const wm = m.weeks.find((w) => w.key === mondayOf(localDate(t)))?.money;
    weekSlot.show(weekKey(wm), () => weekView(wm));
    askWork();
    const items = needsAttention(m.weeks, statementDiffs(loads, m), work ? noTapItems(work.get()) : []);
    attentionSlot.show(attentionKey(items), () => attentionView(items, openAttention));
  }

  /** The live counters, 10×/s: the tracker's distance (moved on at the current speed), else the clock. */
  function tickCounters(): void {
    if (!live || !isOpen) return;
    const s = deps.store.get();
    const t = now();
    if (s.progress !== lastProgress) { lastProgress = s.progress; lastProgressAt = t; }
    const trip = s.routeSource.kind === 'load' && s.routeSource.loadId === live.load.id && s.profile
      ? tripDistance(s.tripPlannedM, s.profile.stats.totalDistance, s.progress?.distanceAlong ?? 0) : null;
    const own = trip?.totalM ?? null;
    const tracking = trip !== null && s.liveMode !== 'off' && s.progress !== null;
    let alongM: number | null = null;
    if (tracking && trip && own !== null) {
      // a GPS correction (or a reroute onto a longer road) must not wind the counters back
      const ahead = extrapolateAlong(trip.alongM, s.liveMode === 'gps' ? s.speedMps : null, t - lastProgressAt, TODAY_UI.counterExtrapolateMaxMs, own);
      alongM = Math.max(ahead, shownAlong.get(live.load.id) ?? 0);
      shownAlong.set(live.load.id, alongM);
    }
    const out = liveEarnings({
      rate: live.load.rate, cutPercent: LOADS_UI.companyCutPercent, fuelUsd: live.fuelUsd,
      pickupAt: stopInstant(live.load.pickup, 'start'), deliveryAt: stopInstant(live.load.delivery, 'end'), now: t,
      routeM: own, alongM, loadMiles: live.miles,
    });
    if (!out) { live.counters.el.hidden = true; return; }
    live.counters.el.hidden = false;
    live.counters.set(out, currency.current());
    if (alongM !== null && own !== null && live.tracked) {
      setMeter(live.meter, alongM / own);
      const miles = live.miles;
      const c = liveCardModel([live.load], t, { alongM, totalM: own }, () => miles);
      if (c && live.line.textContent !== c.line) live.line.textContent = c.line;
    }
  }

  // the bot: a read emits "updating" and then "updated" or "error"; only a change of what is shown rebuilds anything
  const warnIfFailed = (): void => {
    const st = svc.status();
    if (st.phase === 'updated') warned = false;
    if (st.phase === 'error' && st.loggedIn && !warned) { warned = true; toast(failureToast(st, svc.current().length), { type: 'error' }); }
  };
  svc.subscribe(() => {
    if (!isOpen) return;
    warnIfFailed();
    render();
  });
  deps.fuel?.subscribe(() => render());
  deps.store.subscribe(['routeSource', 'liveMode', 'profile'], render);
  // progress (about 1×/s) only moves the meter and the miles line: the counters do it 10×/s for a load with a rate, this
  // for one without; a full render only when the tracker starts or stops following the card's load
  deps.store.subscribe(['progress'], () => {
    if (!isOpen || !shown) return;
    const base = liveCardModel(svc.current(), now(), null);
    const tr = base && base.load.id === shown.load.id ? track(base) : null;
    if ((tr !== null) !== shown.tracked) { render(); return; }
    if (live || !tr || !card) return;
    const miles = shown.miles;
    const c = liveCardModel([shown.load], now(), tr, () => miles);
    if (c?.fraction != null) setMeter(card.meter, c.fraction);
    if (c && card.line.textContent !== c.line) card.line.textContent = c.line;
  });
  // re-read the bot while Today is open: on open, on a poll and on coming back to the app (Money does the same while it
  // is open; only one page is open at a time, and the service shares a read under way and skips one just made)
  const reread = (): void => {
    if (!isOpen || document.visibilityState !== 'visible' || !svc.status().loggedIn) return;
    void svc.refreshIfStale(LOADS.refreshMinGapMs);
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { render(); reread(); } });

  return {
    open() {
      isOpen = true; warned = false; page.open(); render(); warnIfFailed(); reread();
      window.clearInterval(timer); window.clearInterval(counterTimer); window.clearInterval(poll);
      timer = window.setInterval(render, TODAY_UI.tickMs);
      poll = window.setInterval(reread, LOADS.pollMs);
      void fx.refresh();
      counterTimer = window.setInterval(tickCounters, TODAY_UI.counterTickMs);
    },
    close() { isOpen = false; page.close(); window.clearInterval(timer); window.clearInterval(counterTimer); window.clearInterval(poll); },
  };
}
