// The Fuel page: This trip · By week · Fill-ups · Recorded · Truck. A phone shows one view at a time (segmented control); the rail layout shows
// the weeks beside the trip cards and the truck settings (CSS, src/styles/fuel.css). Wraps the existing truck pieces.
import '../styles/finance.css';
import '../styles/loads.css';
import '../styles/fuel.css';
import { loadAuth } from '../loads/auth';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import type { FuelView } from '../loads/fuelService';
import { isLive } from '../loads/live';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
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
import { createSettingsPanel } from '../truck/ui/settingsPanel';
import { createSpeedPanel } from '../truck/ui/speedPanel';
import { buildMetrics, qualityIndicator, type Metric } from '../truck/ui/viewModel';
import type { SimulationClient } from '../truck/worker/simulationClient';
import { searchPlaces, type Place } from '../geocode/photon';
import { createRecordedView } from '../trip/recordedView';
import { createTripsView } from '../trip/tripsView';
import { sharedTripStore, type TripStore } from '../trip/tripStore';
import { applyTheme, saveTheme } from '../util/theme';
import { renderByWeek } from './byWeek';
import { sharedFillups, type FillupStore } from './fillupStore';
import { renderFillups } from './fillupsView';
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
}

export interface FuelPage {
  el: HTMLElement;
  /** The live speed forecast for the active route. */
  forecast: Forecast;
  open(): void;
  close(): void;
  destroy(): void;
}

type View = 'trip' | 'weeks' | 'fillups' | 'recorded' | 'trips' | 'truck';
const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'trip', label: 'This trip' }, { id: 'weeks', label: 'By week' }, { id: 'fillups', label: 'Fill-ups' },
  { id: 'recorded', label: 'Recorded' }, { id: 'trips', label: 'Trips' }, { id: 'truck', label: 'Truck' },
];

export function createFuelPage(deps: FuelPageDeps): FuelPage {
  const { store, truck, settings, fuel } = deps;
  const dt = defaultDrivetrain();
  const getProfile = () => profileFromSettings(settings.get()).profile;
  const syncProfile = (): void => truck.set({ profile: getProfile() });
  syncProfile();
  const unsubSettings = settings.subscribe(syncProfile);

  const forecast = createForecast({ store, settings, getProfile, client: deps.client });
  const metrics = createMetricsView();
  const speed = createSpeedPanel(settings);
  const compare = createComparisonPanel(settings);
  const settingsPanel = createSettingsPanel(settings, getProfile);
  const diag = createDiagnostics();

  const themeBtn = h('button', { type: 'button', class: 'tk-back tk-theme' });
  const syncTheme = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeBtn.textContent = dark ? '☀' : '☾';
    themeBtn.title = dark ? 'Switch to light mode' : 'Switch to night mode';
    themeBtn.setAttribute('aria-label', themeBtn.title);
  };
  themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    saveTheme(next);
    window.dispatchEvent(new Event('ep:theme'));
  });
  window.addEventListener('ep:theme', syncTheme);
  syncTheme();

  const priceBtn = h('button', { type: 'button', class: 'tk-btn' }, 'Add diesel price');
  const track = h('input', { id: 'tk-track', type: 'checkbox' });
  track.addEventListener('change', () => truck.set({ tracking: track.checked }));
  const tripText = h('span', { class: 'tk-trip-text', 'aria-live': 'polite' });
  const resetTrip = h('button', { type: 'button', class: 'tk-btn' }, 'Reset trip');
  resetTrip.addEventListener('click', () => truck.resetTrip(Date.now()));
  const tracking = h('div', { class: 'tk-trip' },
    h('label', { class: 'tk-check', for: 'tk-track' }, track, ' Track fuel on this drive'), tripText, resetTrip);

  const cards = createTripCards({ metrics, speed, compare, diag, tracking: h('div', { class: 'fp-track' }, priceBtn, tracking), openMap: deps.showMap });
  const weeksBox = h('section', { class: 'fp-weeks', 'aria-label': 'Fuel by week' });
  const fillupsBox = h('section', { class: 'fp-fillups', 'aria-label': 'Fill-ups' });
  const tripStore = deps.tripStore ?? sharedTripStore();
  const fillupStore = deps.fillupStore ?? sharedFillups();
  const recorded = createRecordedView({ store: tripStore, showMap: deps.showMap, showLoads: deps.showLoads });
  const recordedBox = h('div', { class: 'fp-recorded' }, recorded.el);
  const trips = createTripsView({ store: tripStore, fillups: fillupStore, loads: deps.loads, search: deps.search ?? ((q) => searchPlaces(q)), showMap: deps.showMap, openRecorded: () => setView('recorded') });
  const tripsBox = h('div', { class: 'fp-trips' }, trips.el);
  let recordedAsked = false; // the bot's day list is read when the view is first seen on each visit
  const refreshRecorded = (): void => {
    if (recordedAsked || el.hidden) return;
    if (el.dataset.view !== 'recorded' && el.dataset.view !== 'trips' && document.documentElement.dataset.nav !== 'rail') return;
    recordedAsked = true;
    recorded.refresh();
    trips.refresh();
  };
  const truckBox = h('div', { class: 'fp-truck' }, settingsPanel.el);
  const segButtons = VIEWS.map((v) => h('button', { type: 'button', class: 'tk-chip', 'data-view': v.id, 'aria-pressed': 'false', onclick: () => setView(v.id) }, v.label));
  const seg = h('div', { class: 'fp-seg', role: 'group', 'aria-label': 'Fuel views' }, segButtons);
  const el = h('section', { class: 'truck-page fuel-page', 'aria-label': 'Fuel', hidden: true, 'data-view': 'trip' },
    h('header', { class: 'tk-head' }, h('h1', { tabindex: '-1' }, 'Fuel'), h('span', { class: 'tk-estimated' }, 'Estimated'), themeBtn),
    seg,
    h('div', { class: 'fp-grid' }, h('div', { class: 'fp-left' }, weeksBox, fillupsBox, recordedBox, tripsBox), h('div', { class: 'fp-main' }, cards.el, truckBox)));

  function setView(v: View): void {
    el.dataset.view = v;
    for (const b of segButtons) b.setAttribute('aria-pressed', String(b.dataset.view === v));
    refreshRecorded();
  }
  setView('trip');
  priceBtn.addEventListener('click', () => { setView('truck'); settingsPanel.open('tk-f-price'); });

  let loads: Load[] = [];
  let loadsAsked = false;
  const refreshLoads = (): void => {
    void deps.loads().then((l) => { loads = l; loadsAsked = true; schedule(); }, () => { loadsAsked = true; });
  };

  let botReached: boolean | null = null; // null until the first try after this page was opened
  const refreshFillups = (): void => {
    void deps.syncFillups().then((ok) => { botReached = ok; renderFillupsBox(); }, () => { botReached = false; renderFillupsBox(); });
  };
  const fillupOpen = new Set<string>();
  const renderFillupsBox = (): void => {
    fillupsBox.replaceChildren(renderFillups({
      fillups: fillupStore.all(), syncedAt: fillupStore.syncedAt(), botReached, now: new Date(), loggedIn: loadAuth() !== null, openLoads: deps.showLoads, open: fillupOpen,
    }));
  };

  const renderWeeks = (): void => {
    weeksBox.replaceChildren(renderByWeek({ loads, records: fuel.lookupRecords(), now: Date.now(), loggedIn: loadAuth() !== null, openLoads: deps.showLoads }));
  };

  let queued = false;
  const render = (): void => {
    queued = false;
    const f = forecast.get();
    const s = store.get();
    const t = truck.get();
    const set = settings.get();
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
      reference: ref, impact: f.impact, live: t.live, liveOn, updated, remaining, dieselPrice: set.dieselPrice,
      computing: f.status === 'computing' || f.status === 'noProfile',
    });
    metrics.update(saved && s.routes.length ? savedMetrics(base, saved) : base, qualityIndicator(ref, t.live));
    speed.update(f);
    compare.update(f);
    diag.update(t.live, f, t.profile, dt);
    cards.setLoad(load ? { title: routeTitle(load), live: isLive(load, Date.now()) } : null);
    cards.setLive(liveOn);
    const noRoute = f.status === 'noRoute' || f.status === 'error';
    cards.setEmpty(!noRoute ? null : f.status === 'error' ? (f.message ?? 'The forecast could not be calculated.') : "Open a load's route on the Map to see its fuel.");
    const price = set.dieselPrice;
    cards.setProgress(t.tracking && price !== null && remaining?.covered ? { usedUsd: t.trip.fuelGal * price, leftUsd: remaining.remainingFuelGal * price } : null);
    priceBtn.hidden = price !== null;
    track.checked = t.tracking;
    const sum = summarizeTrip(t.trip);
    tripText.textContent = t.tracking || sum.distanceMiles > 0
      ? `${fmtGal(sum.fuelGal)} gal over ${(t.trip.distanceM / M_PER_MILE).toFixed(1)} mi${sum.tripMpg ? ` (${fmtMpg(sum.tripMpg)} mpg)` : ''}${sum.partial ? ', partial' : ''}`
      : 'No trip tracked yet';
    renderWeeks();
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
      el.hidden = false;
      truck.set({ pageActive: true });
      if (!loadsAsked || !loads.length) refreshLoads();
      botReached = null;
      recordedAsked = false;
      refreshRecorded();
      refreshFillups(); // a fill-up may have been logged since the page was last open; the saved copy shows meanwhile
      render();
      el.querySelector<HTMLElement>('h1')?.focus();
    },
    close() {
      el.hidden = true;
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
