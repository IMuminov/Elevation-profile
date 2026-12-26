// The Today page (design Part 7): the live load, the week so far, and what needs attention. The opening page.
// It reads the loads service: logged out it asks for the login, a failed read shows and toasts, and while it is open it
// re-reads the bot (on open, on a poll, on coming back to the app). Parts are rebuilt only when what they show changes.
import '../styles/today.css';
import '../styles/weather.css';
import { LOADS, LOADS_UI, TODAY_UI } from '../config';
import type { Load } from '../loads/api';
import type { FuelNow } from '../fuel/fuelNow';
import type { FuelView } from '../loads/fuelService';
import type { LoadsService } from '../loads/service';
import { placeOf } from '../loads/summary';
import { sharedFillups } from '../fuel/fillupStore';
import { sharedFx } from '../money/fx';
import { fuelPlanOf } from '../work/tripMoney';
import { mondayOfDate } from '../work/clock';
import type { WorkModel } from '../work/types';
import type { Store } from '../state/store';
import { stopZone } from '../loads/time';
import { localTimes, showZone } from '../util/placeTime';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { stampParts, stampsKey, type StampParts } from '../entry/stampsView';
import { weightButton, weightKey } from '../entry/weightButton';
import { createSyncStrip } from '../sync/pendingUi';
import { sharedOutbox } from '../sync/shared';
import { createAppFullscreenButton } from '../ui/appFullscreen';
import { createTitledPage } from '../ui/titledPage';
import { toast } from '../ui/toast';
import { needsAttention, type AttentionItem } from './attention';
import { statementDiffs, statementFaults } from './statementDiffs';
import type { WorkService } from '../work/service';
import { createCounters, type Counters } from './counters';
import { createCurrencyChoice } from './currency';
import { extrapolateAlong, liveEarnings } from './earnings';
import { liveCardModel, progress, type LiveCardModel } from './liveCard';
import { createSlot } from './slot';
import { attentionTarget, failureToast, todayView } from './state';
import { loadDetailsKey, loadDetailsView } from './loadDetails';
import { attentionKey, attentionView, liveCardKey, liveCardView, setLine, setMeter, stateView, weekKey, weekView, type LiveCardParts } from './view';
import { tripDistance } from '../live/tripDistance';
import { searchPlaces } from '../geocode/photon';
import { createLiveEta } from './liveEta';
import { dueAt } from './onTime';
import { mountTodayWeather } from './weather';
import { fuelTile } from './fuelTile';
import { createTerrainStrip } from './terrainStrip';
import { pillsView } from './pills';

export interface TodayPageDeps {
  store: Store;
  /** The loads the bot saved, shared with Money and Trips (the login lives on Money). */
  service: Pick<LoadsService, 'current' | 'status' | 'refresh' | 'refreshIfStale' | 'subscribe'>;
  fuel?: FuelView;
  /** Weeks, where the loads and the login are. */
  showMoney(): void;
  /** The load's Trip screen on Weeks. */
  openLoad(id: string): void;
  /** Weeks with this pay week (Monday) showing, scrolled to its pay statement. */
  openWeek(monday: string): void;
  /** One of the sources under Weeks → Data (a fill-up without trip miles, a day not recorded). */
  openData?(item: 'fillups' | 'days'): void;
  /** The load's route on the Map. */
  openRoute(load: Load): void;
  showSettings(): void;
  /** The Map page (the Weather screen's "Stop before it" shows the stop there). */
  showMap?(): void;
  /** The current route's fuel cards (they were Fuel · Now); loaded when the row is tapped. */
  fuelNow?(): Promise<FuelNow>;
  /** The app's one work model (`work/service.ts`, I5): everything Today shows of trips and weeks is read off it. */
  work(): Promise<Pick<WorkService, 'get' | 'subscribe'>>;
  now?(): number;
}


export function mountTodayPage(app: HTMLElement, deps: TodayPageDeps): { open(): void; close(): void } {
  const now = (): number => (deps.now ?? Date.now)();
  const svc = deps.service;
  const gear = h('button', { type: 'button', class: 'td-gear', 'aria-label': 'Settings', onclick: deps.showSettings }, h('span', { class: 'td-gear-disc' }, icon('settings', 18)));
  // the counters' currency: US dollars or Uzbek sum, one button next to Settings (owner, 2026-12-17)
  const fx = sharedFx();
  const currency = createCurrencyChoice(fx, () => tickCounters());
  currency.button.hidden = true;
  // no large "Today" title: the live card starts at the top (owner, 2026-12-17)
  const page = createTitledPage({ page: 'today', title: 'Today', noHeading: true });
  page.content.classList.add('td-content');
  // the page's own top row (design "Calm with a terrain line", owner 2026-12-17): the live dot and the load's name (the
  // button to its route), then "$ | UZS" and Settings
  const titleSlot = createSlot();
  const top = h('div', { class: 'td-top' }, h('div', { class: 'td-top-title' }, titleSlot.el), currency.button, createAppFullscreenButton({ kind: 'disc' }), gear);
  // fixed places, each rebuilt only on a change: the state (login / loading / error / stale note), then two columns
  // that sit side by side on a wide page (src/styles/today.css)
  const stateSlot = createSlot();
  const liveSlot = createSlot();
  const weekSlot = createSlot();
  const forecastSlot = createSlot();
  const detailsSlot = createSlot();
  const attentionSlot = createSlot();
  const stampSlot = createSlot();
  const weightSlot = createSlot();
  const otherTimeSlot = createSlot();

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
  // Add a load / Fill up / Fuel now: three pills under the figures (design "Calm with a terrain line", owner 2026-12-17);
  // the stop buttons (Picked up / Delivered) in a row of their own under them, not floating (owner, 2026-12-17)
  const pills = pillsView({ fuelNow: deps.fuelNow ? openFuelNow : null });
  // under the live card: the weather where the truck is, then the planned fuel (owner, 2026-12-17)
  const weather = mountTodayWeather({ store: deps.store, push: (s) => page.stack.push(s), now, ...(deps.showMap ? { showMap: deps.showMap } : {}) });
  // the route's elevation with the truck on it, in the top part; built once, it redraws only on a new route
  const terrain = createTerrainStrip();
  // the load's figures and the week, in one quiet card; the figures go in while the load counts
  const figures = h('div', { class: 'td-figures' });
  const metrics = h('section', { class: 'td-card td-metrics', 'aria-label': 'This load and this week' }, figures, weekSlot.el);
  // the two tiles side by side (a phone included: design C); the stop rows and "Needs attention" in one rows card, last
  // (owner, 2026-12-16: collapsed)
  const rows = h('div', { class: 'td-rows' }, otherTimeSlot.el, detailsSlot.el, attentionSlot.el);
  const main = h('div', { class: 'td-col td-col-main' }, liveSlot.el, h('div', { class: 'td-pair' }, weather.el, forecastSlot.el), metrics);
  const side = h('div', { class: 'td-col td-col-side' }, pills, stampSlot.el, weightSlot.el, rows);
  const body = h('div', { class: 'td-body' }, stateSlot.el, main, side);
  page.content.append(top, createSyncStrip(sharedOutbox(), svc), body);
  app.append(page.el);

  let isOpen = false;
  let warned = false; // one toast per visit while the bot cannot be read
  let timer = 0;
  let counterTimer = 0;
  let poll = 0;
  let card: LiveCardParts | null = null;
  // the card's load as last drawn, its loaded miles (the work model's) and whether the tracker follows it
  let shown: { load: Load; miles: number | null; tracked: boolean } | null = null;
  // what the live counters read 1×/s; set by render() while a live load with a rate is on the card
  let live: { load: Load; fuelUsd: number | null; fuelGal: number | null; plannedMpg: number | null; miles: number | null; counters: Counters; meter: HTMLElement | null; line: HTMLElement; tracked: boolean; pickupAt: number | null; deliveryAt: number | null; dueAt: number | null } | null = null;
  let counters: Counters | null = null;
  let burn: ((fraction: number | null) => void) | null = null;
  let stamps: StampParts | null = null;
  // the tracker's last update and when it came (to move on smoothly between updates); the furthest distance shown, per load
  let lastProgress: unknown = null;
  let lastProgressAt = 0;
  const shownAlong = new Map<string, number>();
  fx.subscribe(() => tickCounters());
  // the traffic ETA (TomTom through the bot), asked every 10 minutes while a load is live
  const liveEta = createLiveEta({ store: deps.store, search: (q) => searchPlaces(q), now });

  const track = (c: LiveCardModel | null): { alongM: number; totalM: number } | null => {
    const s = deps.store.get();
    if (!c || c.state !== 'live' || !c.load || s.liveMode === 'off' || s.routeSource.kind !== 'load' || s.routeSource.loadId !== c.load.id) return null;
    if (!s.progress || !s.profile) return null;
    // after automatic reroutes: the planned trip length, done = that minus the miles left on the current route
    return tripDistance(s.tripPlannedM, s.profile.stats.totalDistance, s.progress.distanceAlong);
  };
  // the work model: asked for once, when there are loads to show; until it is there the page shows the skeleton
  let work: Pick<WorkService, 'get' | 'subscribe'> | null = null;
  let workAsked = false;
  const askWork = (): void => {
    if (workAsked) return;
    workAsked = true;
    void deps.work().then((w) => { work = w; w.subscribe(() => render()); render(); }, () => { workAsked = false; });
  };
  const milesOf = (m: WorkModel, id: string): number | null => m.trips.find((t) => t.id === id)?.miles.loaded?.v ?? null;

  const openAttention = (it: AttentionItem): void => {
    const to = attentionTarget(it);
    if (to?.kind === 'load') deps.openLoad(to.id);
    else if (to?.kind === 'week') deps.openWeek(to.monday);
    else if (to?.kind === 'data' && deps.openData) deps.openData(to.item);
    else deps.showMoney();
  };

  const fuelCard = (t: ReturnType<typeof fuelTile>): HTMLElement => { burn = t.setBurn; return t.el; };
  /** The route's elevation under the top part while the tracker follows the card's load; the truck at `profileAlong`. */
  function drawTerrain(model: LiveCardModel | null, profileAlong?: number): void {
    const s = deps.store.get();
    const on = model?.state === 'live' && model.fraction !== null && s.profile !== null;
    terrain.setRoute(on && s.profile ? s.profile.points : null);
    terrain.setAlong(on ? profileAlong ?? s.progress?.distanceAlong ?? null : null);
  }

  function render(): void {
    if (!isOpen) return;
    const st = svc.status();
    const loads = svc.current();
    const view = todayView(st, loads.length);
    // Fuel now is about the route on the map, not the bot: it stays reachable logged out or while the bot is down
    main.hidden = rows.hidden = stampSlot.el.hidden = weightSlot.el.hidden = view !== 'ready';
    if (view !== 'ready') {
      live = null;
      titleSlot.show('', () => null);
      stateSlot.show(`${view}|${st.text}|${st.loginNote}`, () => stateView(view, st, { showMoney: deps.showMoney, retry: () => void svc.refresh() }));
      return;
    }
    // saved loads but the last read failed: say so above them (the toast said it too)
    stateSlot.show(st.phase === 'error' ? `stale|${st.text}` : '', () => (st.phase === 'error' ? h('p', { class: 'ns-note td-stale', role: 'status' }, st.text) : null));

    askWork();
    if (!work) {
      live = null;
      titleSlot.show('', () => null);
      liveSlot.show('wait', () => h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your trips' }, h('span'), h('span')));
      return;
    }
    const t = now();
    const m = work.get();
    const records = deps.fuel?.lookupRecords();
    const base = liveCardModel(m, t, null);
    const model = base ? liveCardModel(m, t, track(base)) : null;
    // the money counts from leaving the shipper loaded: nothing while waiting at the shipper
    const counting = model?.state === 'live' && !!model.load?.rate && (model.trip?.status === 'loaded' || model.trip?.status === 'at-delivery');
    currency.button.hidden = !counting;
    const cardKey = `${liveCardKey(model, counting)}|${localTimes()}|${stopZone(model?.load?.delivery) ?? ''}`;
    liveSlot.show(cardKey, () => {
      counters = counting ? createCounters(placeOf(model?.load?.delivery)?.city ?? '', showZone(stopZone(model?.load?.delivery))) : null;
      figures.replaceChildren(...(counters ? [counters.el] : []));
      if (!model) { card = null; return h('p', { class: 'ns-note td-none' }, 'No live or upcoming load.'); }
      const l = model.load;
      card = liveCardView(model, {
        counters, terrain: terrain.el,
        openLoad: () => { if (l) deps.openLoad(l.id); },
        openRoute: () => { const x = l ? svc.current().find((y) => y.id === l.id) ?? l : null; if (x) deps.openRoute(x); },
      });
      return card.el;
    });
    titleSlot.show(cardKey, () => (model ? card?.title ?? null : null));
    if (card && model) {
      setLine(card.line, model.line);
      if (model.fraction !== null) setMeter(card.meter, model.fraction);
    }
    drawTerrain(model);
    const trip = model?.state === 'live' ? model.trip : null;
    const forecastRecord = model?.load ? records?.get(model.load.id) : null;
    forecastSlot.el.dataset.forecastId = forecastRecord?.forecastId ?? '';
    forecastSlot.show(JSON.stringify(forecastRecord ?? null), () => { burn = null; return forecastRecord ? fuelCard(fuelTile(forecastRecord, () => {
      const src = deps.store.get().routeSource;
      if (src.kind === 'load' && src.loadId === forecastRecord.loadId) return openFuelNow();
      if (model?.load && deps.fuelNow) void import('../loads/openRoute').then(r => r.openLoadRoute(model.load!, {
        store: deps.store, search: q => searchPlaces(q), showMap: openFuelNow, toast: m => toast(m, { type: 'error' }),
      }));
    })) : null; });
    shown = trip ? { load: trip.load, miles: milesOf(m, trip.id), tracked: model?.fraction !== null } : null;
    live = card && counters && trip
      // the counters run the trip's fuel plan (the saved estimate) along the route; its measured fuel comes with fill-ups
      ? { load: trip.load, plannedMpg: records?.get(trip.id)?.mpg ?? null, fuelUsd: fuelPlanOf(records?.get(trip.id))?.usd ?? null, fuelGal: fuelPlanOf(records?.get(trip.id))?.gal ?? null, miles: milesOf(m, trip.id), counters, meter: card.meter, line: card.line, tracked: model?.fraction !== null,
        // a load held open past its appointment (work/held.ts) has no delivery time of its own: the appointment stands in
        pickupAt: trip.phases.find((p) => p.kind === 'loaded')?.startTs ?? trip.startTs, deliveryAt: (trip.endTs === null && trip.delivery.depart?.src === 'board' ? dueAt(trip.load.delivery) : null) ?? trip.delivery.depart?.ts ?? null, dueAt: dueAt(trip.load.delivery) }
      : null;
    tickCounters();

    const week = m.weeks.find((w) => w.key === mondayOfDate(m.today));
    weekSlot.show(weekKey(week), () => weekView(week));
    const items = needsAttention({ work: m, fillups: sharedFillups().all(), statementDiffs: statementDiffs(loads, m), statementFaults: statementFaults() });
    const detailed = model?.load ?? null, next = model?.state !== 'live';
    detailsSlot.show(loadDetailsKey(detailed, next), () => (detailed ? loadDetailsView(detailed, next) : null));
    attentionSlot.show(attentionKey(items), () => attentionView(items, openAttention));
    const sk = stampsKey(loads, now());
    stampSlot.show(sk, () => { stamps = stampParts(loads, now()); return stamps ? h('div', { class: 'td-capsules' }, ...stamps.capsules) : null; });
    const weighed = model?.state === 'live' ? model.load : null;
    weightSlot.show(weightKey(weighed), () => (weighed ? weightButton(weighed) : null));
    otherTimeSlot.show(sk, () => (stamps ? h('div', { class: 'td-rows-list' }, ...stamps.others) : null));
  }

  /** The live counters, 1×/s: the tracker's distance (moved on at the current speed), else the clock. */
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
      rate: live.load.rate, cutPercent: LOADS_UI.companyCutPercent, fuelUsd: live.fuelUsd, fuelGal: live.fuelGal, plannedMpg: live.plannedMpg,
      pickupAt: live.pickupAt, deliveryAt: live.deliveryAt, now: t,
      routeM: own, alongM, loadMiles: live.miles,
    });
    if (!out) { live.counters.el.hidden = true; burn?.(null); return; }
    live.counters.el.hidden = false;
    burn?.(out.fraction);
    liveEta.tick(live.load);
    live.counters.set(out, currency.current(), liveEta.current(live.load.id), live.dueAt);
    if (alongM !== null && own !== null && live.tracked) {
      setMeter(live.meter, alongM / own);
      // the truck on the route on the map: after reroutes the trip is longer than it, by what was driven before
      if (s.profile) terrain.setAlong(Math.max(0, alongM - (own - s.profile.stats.totalDistance)));
      const c = progress({ alongM, totalM: own }, live.miles);
      if (c) setLine(live.line, c.line);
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
  // progress (about 1×/s) only moves the meter and the miles line: the counters do it 1×/s for a load with a rate, this
  // for one without; a full render only when the tracker starts or stops following the card's load
  deps.store.subscribe(['progress'], () => {
    if (!isOpen || !shown || !work) return;
    const base = liveCardModel(work.get(), now(), null);
    const tr = base && base.load?.id === shown.load.id ? track(base) : null;
    if ((tr !== null) !== shown.tracked) { render(); return; }
    if (live || !tr || !card) return;
    const c = progress(tr, shown.miles);
    if (c) setMeter(card.meter, c.fraction);
    if (c) setLine(card.line, c.line);
    terrain.setAlong(deps.store.get().progress?.distanceAlong ?? null);
    burn?.(c?.fraction ?? null);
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
      weather.open();
      counterTimer = window.setInterval(tickCounters, TODAY_UI.counterTickMs);
    },
    close() { isOpen = false; page.close(); weather.close(); window.clearInterval(timer); window.clearInterval(counterTimer); window.clearInterval(poll); },
  };
}
