// The Weeks page (docs/WEEKS_TRIPS_PLAN.md §6): one segmented control, Trips · Week · Month (owner, 2026-12-18), in
// the page's own top row with "$ | UZS" and Settings, as on Today; Refresh is the pull to refresh of every page, and
// Add a cost / Add a load / Data are pills on the Week view. It took the place of Trips and Money in the bar (§6.1). Every figure is read from the
// one work model (`src/work/service.ts`, I5). A trip opens as a pushed screen with its own address
// (`?tab=weeks&trip=<load id>`).
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import '../styles/today.css';
import '../styles/weeks.css';
import '../styles/weeksMain.css';
import '../styles/weeksTrip.css';
import { LOADS, LOADS_UI, WORK } from '../config';
import { rememberPlace } from '../finance-page/keepPlace';
import type { FillupStore } from '../fuel/fillupStore';
import type { Load } from '../loads/api';
import { loadAuth } from '../loads/auth';
import { routeTitle } from '../loads/format';
import { loginSection } from '../loads/loginView';
import type { LoadsService } from '../loads/service';
import type { FuelView } from '../loads/fuelService';
import type { CostStore } from '../money/costs';
import type { SettlementStore } from '../money/settlement';
import { tripFromUrl, urlForTrip } from '../nav/tabs';
import { isCompact } from '../ui/compact';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { attachPageSwipe } from '../ui/pageSwipe';
import { createSegmented } from '../ui/segmented';
import { slideSwap, type SwapStep } from '../ui/slideSwap';
import { toast } from '../ui/toast';
import { announce } from '../ui/announce';
import { createSyncStrip } from '../sync/pendingUi';
import { sharedOutbox } from '../sync/shared';
import { createAppFullscreenButton } from '../ui/appFullscreen';
import { createTitledPage } from '../ui/titledPage';
import { sharedFx } from '../money/fx';
import { createCurrencyChoice } from '../today/currency';
import { setCash } from './cash';
import { mondayOfDate } from '../work/clock';
import { workMonths } from '../work/months';
import type { Pipeline } from '../work/pipeline';
import type { WorkService } from '../work/service';
import type { Gap, GapPiece, Trip, WorkModel } from '../work/types';
import { showTripTrack } from './showTrack';
import { openCostSheet } from './addCostSheet';
import { openCorrectSheet } from './correctSheet';
import { stopsAround } from '../work/corrections';
import type { EditsStore } from '../work/editsStore';
import { gapScreen } from './gapScreen';
import { dataScreen, openData, type DataDeps, type DataItem } from './dataScreen';
import { monthScreen } from './monthScreen';
import { tripScreen, type TripScreenDeps } from './tripScreen';
import { SUB_SCREEN, SUB_TITLE, type TripSub } from './tripDetails';
import { shortTitle, tripSubtitle } from './tripAnswers';
import { editTolls, fuelStatusOf } from './tripActions';
import { neighborTrip, tripsList, type TripSort } from './tripsList';
import { weekScreen } from './weekScreen';
import { WORDS } from './words';

export interface WeeksPageDeps {
  service: LoadsService;
  work: WorkService;
  fillups: FillupStore;
  costs: CostStore;
  settlements: SettlementStore;
  /** The hand corrections of the four moments (the Trip screen's sheet writes them). */ edits: EditsStore;
  /** The truck phone's days into day facts (§5.2): its progress chip; none: no chip. */
  pipeline?: Pipeline;
  showSettings(): void;
  showMap(): void;
  /** "Open the route on the Map": geocode the load's stops, set the waypoints, show the Map. */
  onShowRoute(load: Load): void;
  /** The background fuel estimates of the loads: a trip shows its state, with Retry and Recalculate. */
  fuel?: Pick<FuelView, 'lookupRecords' | 'state' | 'retry' | 'recalculate' | 'subscribe'>;
}
export interface WeeksPage {
  open(): void;
  close(): void;
  /** Shows a trip's screen (Today's "Open load"). */
  showTrip(id: string): void;
  /** Pushes one of the sources under Data (Today's attention rows, Fuel now's last fill-up). */
  openData(item: DataItem): void;
  /** Shows the week starting this Monday; `toStatement`: scrolled to its pay statement. */
  showWeek(monday: string, toStatement?: boolean): void;
}

type Seg = 'week' | 'trips' | 'month';
const SEGS: readonly Seg[] = ['trips', 'week', 'month'];

export function mountWeeksPage(app: HTMLElement, deps: WeeksPageDeps): WeeksPage {
  const svc = deps.service;
  const gear = h('button', { type: 'button', class: 'td-gear', 'aria-label': 'Settings', onclick: deps.showSettings }, h('span', { class: 'td-gear-disc' }, icon('settings', 18)));
  const currency = createCurrencyChoice(sharedFx(), () => { if (isOpen) slideSwap(body, 0, render); });
  const addCost = (opener: HTMLElement): void => { openCostSheet({ store: deps.costs, today: model().today, opener, onSaved: showCostWeek }); };
  const addLoad = (opener: HTMLElement): void => { void import('../entry/loadSheet').then((m) => m.openLoadSheet({ opener })); };
  const showData = (): void => page.stack.push({ title: WORDS.data, backLabel: WORDS.page, content: dataScreen(dataDeps) });
  // no large title and no kit top bar: the page's own top row (design B/C, owner 2026-12-18)
  const page = createTitledPage({ page: 'weeks', title: WORDS.page, noHeading: true });
  const body = h('div', { class: 'ns-fin-body wk-body' });
  const status = h('p', { class: 'mn-status', role: 'status' });
  const chip = h('div', { class: 'wk-pipe', role: 'status', hidden: true });
  const seg = createSegmented<Seg>({
    items: [{ id: 'trips', label: WORDS.segments.trips }, { id: 'week', label: WORDS.segments.week }, { id: 'month', label: WORDS.segments.month }],
    label: 'Weeks views', key: WORK.ui.segmentKey,
    // the views lie side by side in the order of the tabs
    onChange: (id) => { const from = SEGS.indexOf(shownSeg), to = SEGS.indexOf(id); shownSeg = id; go(Math.sign(to - from) as SwapStep); },
  });
  let shownSeg = seg.value();
  /** Redraws the body with a move: 1 = what comes lies to the right, -1 = to the left, 0 = in place. */
  const go = (step: SwapStep): void => { if (isOpen) slideSwap(body, step, render); else render(); };
  const top = h('div', { class: 'wk-top' }, seg.el, h('span', { class: 'wk-top-gap' }), currency.button, createAppFullscreenButton({ kind: 'disc' }), gear);
  page.content.append(top, createSyncStrip(sharedOutbox(), svc), chip, body, status);
  // Week: a side swipe turns to the older week (left to right) or the newer one (right to left), as the stepper does
  attachPageSwipe(body, {
    host: body,
    enabled: () => isOpen && seg.value() === 'week' && page.stack.depth() === 0 && loads.length > 0 && loadAuth() !== null,
    peek: (step) => { const i = weekIndex(model()) - step; return model().weeks[i] ? weekView(model(), i) : null; },
    turn: (step, drawn) => { drawnWeek = drawn; turnWeek(step); drawnWeek = null; },
    atEnd: (step) => announce(step === 1 ? WORDS.newestWeek : WORDS.oldestWeek),
  });
  // §5.2: "Reading Dec 9 from the truck phone · 3 of 7 days"; when the browser saves data, "Read now"
  const drawChip = (): void => {
    const st = deps.pipeline?.status();
    const show = !!st && (st.state === 'reading' || st.state === 'paused') && !!loadAuth();
    chip.hidden = !show;
    if (!show) return chip.replaceChildren();
    const text = h('span', null, st.text);
    if (st.state !== 'paused') return chip.replaceChildren(text);
    chip.replaceChildren(text, h('button', { type: 'button', class: 'fin-btn', onclick: () => void deps.pipeline?.run(true) }, WORDS.readNow));
  };
  deps.pipeline?.subscribe(drawChip);
  app.append(page.el);

  let loads: Load[] = [];
  let isOpen = false;
  let warned = false;
  let drawnWeek: HTMLElement | null = null; // drawn beside the finger already, taken as it is
  let selected: string | null = null; // the Monday shown; null = the current week
  let sort: TripSort = 'newest';
  let month: string | null = null; // the month shown at the top of Month; null = the newest
  let loginEl: HTMLElement | null = null;
  let loginNote = '';
  let poll = 0, tick = 0;
  let urlTripDone = false;

  const model = (): WorkModel => deps.work.get();
  const width = (): number => page.el.clientWidth || window.innerWidth;
  const wide = (): boolean => !isCompact() && width() >= WORK.ui.twoColumnMinWidth;

  const dataDeps: DataDeps = {
    stack: page.stack, fillups: deps.fillups, costs: deps.costs, settlements: deps.settlements, model, places: () => deps.work.places(), loads: () => loads,
    today: () => model().today, sync: () => svc.sync(), showMap: deps.showMap, showLogin: () => { page.stack.reset(); render(); }, width,
  };

  // the Trip screen on top, redrawn from the new model when it changes (a Refresh brings the bot's Picked up / Delivered)
  let shownTrip: { id: string; holder: HTMLElement } | null = null;
  const fuel = deps.fuel;
  const tripContent = (t: Trip): HTMLElement => tripScreen(t, tripDeps(t));
  const tripDeps = (t: Trip): TripScreenDeps => {
    const m = model();
    return ({
      now: Date.now(), today: m.today, fillups: deps.fillups.all(), trips: m.trips, track: m.track, profile: m.profiles[t.id] ?? null, loads,
      openSub: (x, kind) => openSub(x, kind),
      openRoute: (x) => deps.onShowRoute(x.load), openDays: () => openData(dataDeps, 'days'), showTrack: (x) => void showTrack(x),
      correct: (x, opener) => { openCorrectSheet({ trip: x, stops: stopsAround(x, model().gaps), edits: deps.edits, opener }); },
      editTolls: (x, opener) => editTolls(deps.costs, x, opener),
      afterDelete: () => page.stack.reset(),
      fuelStatus: fuel ? (x) => fuelStatusOf(fuel, x) : undefined,
    });
  };
  const refreshButton = (): HTMLElement => h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': WORDS.refresh, onclick: () => { warned = false; void svc.refresh(); } }, icon('refresh', 22));
  // the screens pushed over it (Money and fuel, Stops and phases, How it went, The load) redraw with it
  let subs: { id: string; kind: TripSub; holder: HTMLElement }[] = [];
  const openSub = (t: Trip, kind: TripSub): void => {
    const holder = h('div', { class: 'wk-trip-holder' }, SUB_SCREEN[kind](t, tripDeps(t)));
    subs = [...subs.filter((x) => x.holder.isConnected), { id: t.id, kind, holder }];
    page.stack.push({ title: SUB_TITLE[kind], backLabel: WORDS.trip, content: holder, actions: [refreshButton()] });
  };
  /** Replaces a holder's screen, keeping the trip chart's cursor where it was (new facts or an estimate came in). */
  const swap = (holder: HTMLElement, next: HTMLElement): void => {
    const focused = holder.querySelector<HTMLElement>('.wk-tc-plots:focus');
    const cursorTs = focused?.dataset.cursorTs;
    holder.replaceChildren(next);
    if (focused) {
      const plots = holder.querySelector<HTMLElement>('.wk-tc-plots');
      if (plots && cursorTs !== undefined) plots.dataset.cursorTs = cursorTs;
      plots?.focus({ preventScroll: true });
    }
  };
  const redrawSubs = (): void => {
    subs = subs.filter((x) => x.holder.isConnected);
    for (const x of subs) {
      const t = model().trips.find((y) => y.id === x.id);
      if (t) swap(x.holder, SUB_SCREEN[x.kind](t, tripDeps(t)));
    }
  };
  const redrawTrip = (): void => {
    redrawSubs();
    if (!shownTrip?.holder.isConnected) { shownTrip = null; return; }
    const t = model().trips.find((x) => x.id === shownTrip?.id);
    if (!t) return;
    const holder = shownTrip.holder;
    swap(holder, tripContent(t));
    // the bar's second line follows the trip (Loaded → Closed), while no screen is pushed over it
    if (!holder.closest('.ns-layer')?.hasAttribute('inert')) page.stack.retitle(shortTitle(t), tripSubtitle(t, Date.now()));
  };

  function openTrip(t: Trip): void {
    const holder = h('div', { class: 'wk-trip-holder' }, tripContent(t));
    shownTrip = { id: t.id, holder };
    page.stack.push({ title: shortTitle(t), subtitle: tripSubtitle(t, Date.now()), look: 'trip', backLabel: WORDS.page, content: holder, actions: [refreshButton()] });
    // a side swipe anywhere on the screen turns to the previous (left to right) or next (right to left) trip, in place
    const screen = holder.closest<HTMLElement>('.ns-layer-body') ?? holder;
    const beside = (step: -1 | 1): Trip | null => (shownTrip ? neighborTrip(model().trips, shownTrip.id, step) : null);
    attachPageSwipe(screen, {
      host: holder, toTop: true, enabled: () => shownTrip?.holder === holder && holder.isConnected,
      peek: (step) => { const x = beside(step); return x && tripContent(x); },
      turn: (step, drawn) => { const x = beside(step); if (x) turnTrip(holder, x, drawn); },
      atEnd: (step) => announce(step === 1 ? WORDS.newestTrip : WORDS.oldestTrip),
    });
    // the pushed screen's history entry carries the trip's address, so a reload or a shared link opens it
    history.replaceState(history.state, '', urlForTrip(t.id, location.href));
  }

  function turnTrip(holder: HTMLElement, t: Trip, content: HTMLElement): void {
    shownTrip = { id: t.id, holder };
    holder.replaceChildren(content);
    holder.closest('.ns-layer-body')?.scrollTo({ top: 0 });
    page.stack.retitle(shortTitle(t), tripSubtitle(t, Date.now()));
    announce(routeTitle(t.load));
    history.replaceState(history.state, '', urlForTrip(t.id, location.href));
  }

  function openGap(p: GapPiece, gap: Gap | null): void {
    page.stack.push({ title: WORDS.between, backLabel: WORDS.page, content: gapScreen(p, gap, Date.now(), model().trips) });
  }

  const showTrack = (t: Trip): Promise<void> => showTripTrack(t, model().track, deps.showMap);

  function showCostWeek(date: string): void {
    selected = mondayOfDate(date);
    if (seg.value() !== 'week') seg.set('week', true);
    else render();
  }

  const skeleton = (): HTMLElement => h('div', { class: 'ns-skeleton', role: 'status', 'aria-label': 'Loading your weeks' }, h('span'), h('span'), h('span'));
  function login(note: string): HTMLElement {
    if (!loginEl || note !== loginNote) {
      loginNote = note;
      loginEl = loginSection(note, () => { render(); void svc.refresh(); });
    }
    return loginEl;
  }

  const weekIndex = (m: WorkModel): number => {
    const key = selected && m.weeks.some((w) => w.key === selected) ? selected : mondayOfDate(m.today);
    return Math.max(0, m.weeks.findIndex((w) => w.key === key));
  };
  function turnWeek(step: -1 | 1): void {
    const m = model();
    const w = m.weeks[weekIndex(m) - step]; // newest first: the next (newer) week is one up the list
    if (!w) return;
    selected = w.key;
    render();
  }

  function weekView(m: WorkModel, index = weekIndex(m)): HTMLElement {
    return weekScreen({
      model: m, index, now: Date.now(), wide: wide(), fillups: deps.fillups.all(), costs: deps.costs,
      settlements: deps.settlements.all(), loads,
      pick: (i) => { selected = m.weeks[i]!.key; go(i < index ? 1 : -1); },
      openTrip, onCostSaved: (date) => { page.stack.reset(); showCostWeek(date); }, addCost, addLoad, openData: showData,
      push: (title, content) => page.stack.push({ title, backLabel: WORDS.page, content }),
    });
  }

  function bodyKey(): string {
    const st = svc.status();
    const auth = loadAuth() !== null;
    return [seg.value(), auth, auth ? '' : st.loginNote, loads.length ? JSON.stringify(loads) : `${st.phase}:${st.text}`].join('\u0001');
  }
  let drawnKey = '';
  let liveSig = '';
  const liveOf = (m: WorkModel): string => `${m.current?.id ?? ''}|${m.current?.status ?? ''}|${m.openGap?.id ?? ''}|${m.today}`;

  function renderStatus(): void {
    const st = svc.status();
    const auth = loadAuth() !== null;
    currency.button.hidden = !auth || !loads.length;
    status.textContent = auth && !(st.phase === 'error' && !loads.length) ? st.text : '';
  }

  function render(): void {
    const restore = rememberPlace(body);
    drawnKey = bodyKey();
    redrawTrip();
    build();
    restore();
  }

  function build(): void {
    const v = seg.value();
    const st = svc.status();
    setCash(currency.current());
    renderStatus();
    // one frame for all three views, so the segmented control never moves when the view changes: on a wide page the
    // content is full width and left-aligned under the title for every view; Trips and Month keep a reading-width body
    page.content.classList.toggle('is-wide', wide());
    body.dataset['view'] = v;
    // logged out: the login, and Data still opens (the costs, fill-ups and recorded days kept on the device)
    // with no week to show (logged out, no loads yet, an error), Data still opens: what is kept on the device
    const dataPill = (): HTMLElement => h('div', { class: 'td-pills wk-pills' }, h('button', { type: 'button', class: 'td-pill', 'data-fkey': 'data', onclick: showData }, icon('list', 17), h('span', null, WORDS.data)));
    if (!loadAuth()) return body.replaceChildren(login(st.loginNote), dataPill());
    loginEl = null;
    if (!loads.length) {
      if (st.phase === 'error') return body.replaceChildren(h('div', { class: 'fin-retry', role: 'alert' }, h('span', null, st.text), h('button', { type: 'button', class: 'fin-btn', onclick: () => void svc.refresh() }, 'Retry')), dataPill());
      if (st.phase !== 'updated') return body.replaceChildren(skeleton());
      return body.replaceChildren(h('p', { class: 'ns-note' }, WORDS.noLoads), dataPill());
    }
    const m = model();
    liveSig = liveOf(m);
    if (v === 'week') body.replaceChildren(drawnWeek ?? weekView(m));
    else if (v === 'trips') body.replaceChildren(tripsList({ model: m, now: Date.now(), sort, onSort: (s) => { sort = s; go(0); }, openTrip, openGap }));
    else body.replaceChildren(monthScreen({ months: workMonths(m.weeks), model: m, now: Date.now(), wide: wide(), selected: month, pick: (k) => { month = k; go(0); }, openWeek: (monday) => { selected = monday; seg.set('week', true); } }));
    openUrlTrip(m);
  }

  /** A `?tab=weeks&trip=` address opens that trip once, when the loads are in. */
  function openUrlTrip(m: WorkModel): void {
    if (urlTripDone) return;
    const id = tripFromUrl(location.href);
    if (!id) { urlTripDone = true; return; }
    const t = m.trips.find((x) => x.id === id);
    if (!t) return;
    urlTripDone = true;
    if (page.stack.depth() === 0) openTrip(t);
  }

  const redraw = (): void => { if (isOpen) render(); };
  svc.subscribe(() => {
    loads = svc.current();
    const st = svc.status();
    if (isOpen && st.phase === 'error' && loads.length && !warned) { warned = true; toast('Could not update your loads. Showing what is saved.', { type: 'error' }); }
    if (!isOpen) return;
    if (bodyKey() === drawnKey) renderStatus();
    else go(0); // the skeleton gives way to the weeks
  });
  // the model changes with the fill-ups, the costs, the statements and the estimates: redraw (the loads redraw above)
  deps.work.subscribe(() => { if (isOpen) render(); });
  // a load's fuel estimate starting, failing or finishing redraws the trip shown (its Fuel status line)
  fuel?.subscribe(() => { if (isOpen) redrawTrip(); });
  const shape = (): string => `${wide()}`;
  let wasShape = shape();
  window.addEventListener('resize', () => { if (shape() !== wasShape) { wasShape = shape(); redraw(); } });
  // a trip starts or ends, or the day turns, with the clock: redraw only then
  const checkLive = (): void => {
    if (!isOpen || document.visibilityState !== 'visible' || !loads.length) return;
    if (liveOf(model()) !== liveSig) render();
  };
  const onVisible = (): void => {
    if (!isOpen || document.visibilityState !== 'visible' || !loadAuth()) return;
    checkLive();
    void svc.refreshIfStale(LOADS.refreshMinGapMs);
  };
  document.addEventListener('visibilitychange', onVisible);

  return {
    open() {
      isOpen = true;
      drawChip();
      warned = false;
      loads = svc.current();
      page.open();
      render();
      void svc.refreshIfStale(LOADS.refreshMinGapMs);
      window.clearInterval(poll);
      poll = window.setInterval(onVisible, LOADS.pollMs);
      window.clearInterval(tick);
      tick = window.setInterval(checkLive, LOADS_UI.liveTickMs);
    },
    close() { isOpen = false; page.close(); window.clearInterval(poll); window.clearInterval(tick); },
    showTrip(id) {
      const t = model().trips.find((x) => x.id === id);
      if (t) { page.stack.reset(); openTrip(t); return; }
      // not a trip (undated): its week is unknown; show the trips list
      if (seg.value() !== 'trips') seg.set('trips', true);
    },
    openData(item) { page.stack.reset(); openData(dataDeps, item); },
    showWeek(monday, toStatement = false) {
      selected = monday;
      page.stack.reset();
      if (seg.value() !== 'week') seg.set('week', true);
      else redraw();
      if (toStatement) window.setTimeout(() => body.querySelector<HTMLElement>('button[data-row="statement"]')?.click(), 0);
    },
  };
}
