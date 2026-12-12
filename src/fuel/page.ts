// The Fuel page: Now · Fill-ups · Days (one segmented control under the large title). Money is on Finance; the truck
// settings and the recorded days are on Settings. Wraps the existing truck pieces.
import { currentDieselPrice } from './currentPrice';
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import { FUEL_UI } from '../config';
import { loadAuth } from '../loads/auth';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import type { FuelView } from '../loads/fuelService';
import { isLive } from '../loads/live';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { createSegmented } from '../ui/segmented';
import { createTitledPage } from '../ui/titledPage';
import { summarizeTrip } from '../truck/live/tripTracker';
import { defaultDrivetrain } from '../truck/physics/transmissionModel';
import { M_PER_MILE } from '../truck/physics/units';
import { remainingForecast, updatedForecast } from '../truck/simulation';
import { profileFromSettings, type SettingsStore } from '../truck/state/truckSettings';
import type { TruckStore } from '../truck/state/truckStore';
import { createComparisonPanel } from '../truck/ui/comparisonPanel';
import { createDiagnostics } from '../truck/ui/diagnostics';
import { createForecast, type Forecast } from '../truck/ui/forecast';
import { fmtGal, fmtMpg } from '../truck/ui/format';
import { createMetricsView } from '../truck/ui/metricsView';
import { createSpeedPanel } from '../truck/ui/speedPanel';
import { buildMetrics, hasGpsFix, qualityIndicator, type Metric } from '../truck/ui/viewModel';
import type { SimulationClient } from '../truck/worker/simulationClient';
import { searchPlaces, type Place } from '../geocode/photon';
import { createDaysView } from '../trip/daysView';
import { createRecordedView } from '../trip/recordedView';
import { toast } from '../ui/toast';
import { sharedTripStore, type TripStore } from '../trip/tripStore';
import { todayKey } from '../loads/weeks';
import { sharedFillups, type FillupStore } from './fillupStore';
import { renderFillups } from './fillupsView';
import { placeText, usd as usdCents, whenLabel } from './fillups';
import { createTripCards } from './tripCards';
import { savedMetrics } from './savedMetrics';

export interface FuelPageDeps {
  store: Store;
  truck: TruckStore;
  settings: SettingsStore;
  client: SimulationClient;
  /** The saved estimates (shared with the Loads page's background job). */
  fuel: FuelView;
  /** The saved loads (fetched on demand; empty when logged out). */
  loads(): Promise<Load[]>;
  /** Reads the bot again so new fill-ups reach the local store; true when it answered. */
  syncFillups(): Promise<boolean>;
  /** Where the fill-ups are kept on this device (default: the app's shared store, which the Loads page fills). */
  fillupStore?: FillupStore;
  /** The recorded days kept on this device (default: the app's IndexedDB store). */
  tripStore?: Promise<TripStore>;
  /** Looks up a load's address for the Trips view (default: the app's geocoder). */
  search?(q: string): Promise<Place[]>;
  showMap(): void;
  showLoads(): void;
  showSettings(): void;
  /** Show the developer rows (Diagnostics). */
  debug?: boolean;
}

export interface FuelPage {
  el: HTMLElement;
  /** The live speed forecast for the active route. */
  forecast: Forecast;
  open(): void;
  close(): void;
  destroy(): void;
}

type Seg = 'now' | 'fillups' | 'days';

export function createFuelPage(deps: FuelPageDeps): FuelPage {
  const { store, truck, settings, fuel } = deps;
  const dt = defaultDrivetrain();
  const getProfile = () => profileFromSettings(settings.get()).profile;
  const syncProfile = (): void => truck.set({ profile: getProfile() });
  syncProfile();
  const unsubSettings = settings.subscribe(syncProfile);
  const debug = deps.debug === true;

  const forecast = createForecast({ store, settings, getProfile, client: deps.client });
  const metrics = createMetricsView();
  const speed = createSpeedPanel(settings);
  const compare = createComparisonPanel(settings);
  const diag = createDiagnostics();

  const gear = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Settings', onclick: deps.showSettings }, icon('settings', 22));
  const page = createTitledPage({ page: 'fuel', title: 'Fuel', actions: [gear] });
  page.el.classList.add('fuel-page');
  const scroller = page.content.parentElement as HTMLElement;

  const cards = createTripCards({
    metrics, speed, compare, diag, debug, openMap: deps.showMap,
    push: (title, content) => page.stack.push({ title, backLabel: 'Fuel', content: h('div', { class: 'ns-content fp-pushed' }, content) }),
    setTracking: (on) => truck.set({ tracking: on }),
    resetTrip: () => truck.resetTrip(Date.now()),
    openFillups: () => seg.set('fillups', true),
  });
  const nowBox = h('section', { class: 'fp-now', 'aria-label': 'Now' }, cards.el);
  const fillupsBox = h('div', { class: 'fp-fillups' }); // the list inside is the labelled region
  const tripStore = deps.tripStore ?? sharedTripStore();
  const fillupStore = deps.fillupStore ?? sharedFillups();
  const trips = createDaysView({
    store: tripStore, fillups: fillupStore, loads: deps.loads, search: deps.search ?? ((q) => searchPlaces(q)), showMap: deps.showMap,
    stack: page.stack, width: () => page.el.clientWidth || window.innerWidth, importFiles: () => recorder.pickFiles(), checkBot: () => { void recorder.readBot(); },
  });
  // the empty Days list starts an import or a bot check itself (Settings → Trip recorder has the same buttons); the
  // controller above refreshes when the saved days change
  const recorder = createRecordedView({ store: tripStore, showMap: deps.showMap, showLoads: deps.showLoads, notify: (t) => toast(t, { type: 'info' }) });
  const daysBox = h('div', { class: 'fp-trips', 'aria-label': 'Days' }, trips.el, recorder.input);
  const boxes: Record<Seg, HTMLElement> = { now: nowBox, fillups: fillupsBox, days: daysBox };

  const scrolls = new Map<Seg, number>(); // the scroll position of each segment, kept while the app is open
  let current: Seg = 'now';
  const show = (id: Seg): void => {
    scrolls.set(current, scroller.scrollTop);
    current = id;
    for (const [k, box] of Object.entries(boxes)) box.hidden = k !== id;
    scroller.scrollTop = scrolls.get(id) ?? 0;
  };
  const seg = createSegmented<Seg>({
    items: [{ id: 'now', label: 'Now' }, { id: 'fillups', label: 'Fill-ups' }, { id: 'days', label: 'Days' }],
    label: 'Fuel views', key: FUEL_UI.segmentKey, onChange: show,
  });
  page.content.append(seg.el, nowBox, fillupsBox, daysBox);
  current = seg.value();
  for (const [k, box] of Object.entries(boxes)) box.hidden = k !== current;
  const el = page.el;

  let loads: Load[] = [];
  let loadsAsked = false;
  const refreshLoads = (): void => {
    void deps.loads().then((l) => { loads = l; loadsAsked = true; schedule(); }, () => { loadsAsked = true; });
  };

  let botReached: boolean | null = null; // null until the first try after this page was opened
  let fillupWeek: string | null = null; // the Monday of the week shown on Fill-ups; null = this week
  const refreshFillups = (): void => {
    void deps.syncFillups().then((ok) => { botReached = ok; renderFillupsBox(); }, () => { botReached = false; renderFillupsBox(); });
  };
  let fillupsKey = '';
  const renderFillupsBox = (): void => {
    // render only when something shown changed, so a row that opened a sheet is still there when the sheet closes
    const typicalMpg = settings.get().typicalMpg;
    const key = JSON.stringify([fillupStore.all(), fillupStore.syncedAt(), botReached, loadAuth() !== null, fillupWeek, todayKey(Date.now()), typicalMpg]);
    if (key === fillupsKey) return;
    fillupsKey = key;
    fillupsBox.replaceChildren(renderFillups({
      fillups: fillupStore.all(), syncedAt: fillupStore.syncedAt(), botReached, now: new Date(), loggedIn: loadAuth() !== null, openLoads: deps.showLoads,
      weekKey: fillupWeek, typicalMpg, onWeek: (k) => { fillupWeek = k === todayKey(Date.now()) ? null : k; renderFillupsBox(); },
    }));
  };

  let queued = false;
  const render = (): void => {
    queued = false;
    const f = forecast.get();
    const s = store.get();
    const t = truck.get();
    const price = currentDieselPrice()?.pricePerGal ?? null; // the fill-ups of the last 7 days
    const ref = f.reference;
    const prog = s.progress?.distanceAlong ?? null;
    const liveOn = s.liveMode !== 'off';
    const remaining = ref && prog !== null && liveOn ? remainingForecast(ref.sim, prog) : null;
    const updated = t.tracking && ref && prog !== null
      ? updatedForecast(ref.sim, { fuelGal: t.trip.fuelGal, distanceM: t.trip.distanceM, coveredS: t.trip.coveredS, gapS: t.trip.gapS }, prog)
      : null;
    const src = s.routeSource;
    const load = src.kind === 'load' ? loads.find((l) => l.id === src.loadId) ?? null : null;
    const saved = src.kind === 'load' && !updated ? fuel.record(src.loadId) : null;
    const base: Metric[] = buildMetrics({
      reference: ref, impact: f.impact, live: t.live, liveOn, updated, remaining, dieselPrice: price,
      computing: f.status === 'computing' || f.status === 'noProfile',
    });
    metrics.update(saved && s.routes.length ? savedMetrics(base, saved) : base, qualityIndicator(ref, t.live));
    speed.update(f);
    compare.update(f);
    diag.update(t.live, f, t.profile, dt);
    cards.setLoad(load ? { title: routeTitle(load), live: isLive(load, Date.now()) } : null);
    cards.setLive(liveOn, hasGpsFix(t.live));
    const noRoute = f.status === 'noRoute' || f.status === 'error';
    cards.setEmpty(!noRoute ? null : f.status === 'error' ? (f.message ?? 'The forecast could not be calculated.') : "Open a load's route on the Map to see its fuel.");
    cards.setProgress(t.tracking && price !== null && remaining?.covered ? { usedUsd: t.trip.fuelGal * price, leftUsd: remaining.remainingFuelGal * price } : null);
    const sum = summarizeTrip(t.trip);
    const hasTrip = t.tracking || sum.distanceMiles > 0;
    cards.setTracking(t.tracking, hasTrip
      ? `${fmtGal(sum.fuelGal)} gal over ${(t.trip.distanceM / M_PER_MILE).toFixed(1)} mi${sum.tripMpg ? ` (${fmtMpg(sum.tripMpg)} mpg)` : ''}${sum.partial ? ', partial' : ''}`
      : 'No trip tracked yet', hasTrip);
    const last = fillupStore.all()[0];
    cards.setLastFillup(last ? { place: placeText(last.location), when: whenLabel(last, new Date()), total: usdCents(last.totalUsd), gallons: `${Math.round(last.gallons)} gal` } : null);
    renderFillupsBox();
  };
  const schedule = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  };
  const unsubs = [
    forecast.subscribe(schedule), fillupStore.subscribe(schedule), truck.subscribe(schedule), settings.subscribe(schedule), fuel.subscribe(schedule),
    store.subscribe(['progress', 'liveMode', 'routes', 'activeRouteIndex', 'profile', 'routeSource'], schedule),
  ];
  render();

  return {
    el,
    forecast,
    open() {
      page.open();
      truck.set({ pageActive: true });
      if (!loadsAsked || !loads.length) refreshLoads();
      botReached = null;
      refreshFillups(); // a fill-up may have been logged since the page was last open; the saved copy shows meanwhile
      trips.controller.sync(); // a day saved mid-day gets the rest from the bot
      render();
      el.querySelector<HTMLElement>('h1')?.focus();
    },
    close() {
      page.close();
      truck.set({ pageActive: false });
    },
    destroy() {
      for (const u of unsubs) u();
      unsubSettings();
      forecast.dispose();
      el.remove();
    },
  };
}
