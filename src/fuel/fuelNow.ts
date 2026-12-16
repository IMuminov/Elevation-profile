// Today → Fuel now: the current route's fuel cards (the planned fuel and cost, used and still to burn while driving,
// speed against fuel, route comparison, the last fill-up). It was part of the old Trips page, whose shell went with
// Weeks Part 12; the fill-ups and the recorded days are under Weeks → Data. Wraps the existing truck pieces.
import { currentDieselPrice } from './currentPrice';
import '../styles/fuel.css';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { addressesHash, isOutdated, loadGrossLb } from '../loads/fuelRecord';
import { lbToKg } from '../truck/physics/units';
import type { FuelView } from '../loads/fuelService';
import { isLive } from '../loads/live';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { summarizeTrip } from '../truck/live/tripTracker';
import { defaultDrivetrain } from '../truck/physics/transmissionModel';
import { M_PER_MILE } from '../truck/physics/units';
import { remainingForecast, updatedForecast } from '../truck/simulation';
import { type SettingsStore } from '../truck/state/truckSettings';
import { resolveProfile } from '../truck/state/resolveProfile';
import { sharedCalibStore } from '../trip/calibStore';
import type { TruckStore } from '../truck/state/truckStore';
import { createComparisonPanel } from '../truck/ui/comparisonPanel';
import { createDiagnostics } from '../truck/ui/diagnostics';
import { createForecast, type Forecast } from '../truck/ui/forecast';
import { fmtGal, fmtMpg } from '../truck/ui/format';
import { createMetricsView } from '../truck/ui/metricsView';
import { createSpeedPanel } from '../truck/ui/speedPanel';
import { buildMetrics, hasGpsFix, qualityIndicator, type Metric } from '../truck/ui/viewModel';
import type { SimulationClient } from '../truck/worker/simulationClient';
import { sharedFillups, type FillupStore } from './fillupStore';
import { placeText, usd as usdCents, whenLabel } from './fillups';
import { createTripCards } from './tripCards';
import { budget } from '../history/budget';
import { savedMetrics } from './savedMetrics';

export interface FuelNowDeps {
  store: Store;
  truck: TruckStore;
  settings: SettingsStore;
  client: SimulationClient;
  /** The saved estimates (shared with the loads service's background job). */
  fuel: FuelView;
  /** The saved loads (fetched on demand; empty when logged out). */
  loads(): Promise<Load[]>;
  /** Where the fill-ups are kept on this device (default: the app's shared store, which the loads service fills). */
  fillupStore?: FillupStore;
  showMap(): void;
  /** Weeks → Data → Fill-ups (the "Last fill-up" row). */
  showFillups(): void;
  /** Show the developer rows (Diagnostics). */
  debug?: boolean;
}

/** The current route's fuel cards, shown by Today's Fuel now screen: it says where screens are pushed and when it is on screen. */
export interface FuelNow {
  el: HTMLElement;
  /** The live speed forecast for the active route. */
  forecast: Forecast;
  attach(push: (title: string, content: Node) => void): void;
  setActive(on: boolean): void;
  destroy(): void;
}

export function createFuelNow(deps: FuelNowDeps): FuelNow {
  const { store, truck, settings, fuel } = deps;
  const dt = defaultDrivetrain();
  const calib = sharedCalibStore();
  let loads: Load[] = [];
  const getProfile = () => {
    const profile = resolveProfile(settings.get(), calib).effective;
    const source = store.get().routeSource;
    const load = source.kind === 'load' ? loads.find((l) => l.id === source.loadId) : null;
    return load ? { ...profile, massKg: lbToKg(loadGrossLb(load).lb) } : profile;
  };
  const syncProfile = (): void => truck.set({ profile: getProfile() });
  syncProfile();
  const unsubSettings = settings.subscribe(syncProfile);

  const forecast = createForecast({ store, settings, getProfile, client: deps.client });
  const unsubCalib = calib.subscribe(() => { syncProfile(); forecast.refresh(); });
  const metrics = createMetricsView();
  const speed = createSpeedPanel(settings);
  const compare = createComparisonPanel(settings);
  const diag = createDiagnostics();

  let nowPush: (title: string, content: Node) => void = () => undefined;
  let active = false;
  const cards = createTripCards({
    metrics, speed, compare, diag, debug: deps.debug === true, openMap: deps.showMap,
    push: (title, content) => nowPush(title, content),
    setTracking: (on) => truck.set({ tracking: on }),
    resetTrip: () => truck.resetTrip(Date.now()),
    openFillups: deps.showFillups,
  });
  const el = h('section', { class: 'fp-now', 'aria-label': 'Fuel now' }, cards.el);
  const fillupStore = deps.fillupStore ?? sharedFillups();

  let loadsAsked = false;
  const refreshLoads = (): void => {
    void deps.loads().then((l) => { const old = getProfile().massKg; loads = l; loadsAsked = true; if (getProfile().massKg !== old) { syncProfile(); forecast.refresh(); } schedule(); }, () => { loadsAsked = true; });
  };

  const summary = h('p',{class:'ns-note',hidden:true});
  el.prepend(summary);
  let rerouteId = '';
  let queued = false;
  const render = (): void => {
    queued = false;
    const f = forecast.get();
    const s = store.get();
    const t = truck.get();
    const price = currentDieselPrice()?.pricePerGal ?? null; // the fill-ups of the last 7 days
    const idle = budget(fillupStore.all(),Date.now(),f.scenario).selected;
    const stop = f.scenario?.promoted ? f.scenario.behavior.stoppedSPerM ?? 0 : 0;
    const raw = f.reference;
    const distance = raw?.sim.totals.distanceM ?? 0;
    const gal = (raw?.fuelGal ?? 0) + distance * idle;
    const ref = raw && gal > 0 ? { ...raw, fuelGal:gal, mpg:distance/M_PER_MILE/gal } : raw;
    const prog = s.progress?.distanceAlong ?? null;
    const liveOn = s.liveMode !== 'off';
    const remaining = ref && prog !== null && liveOn ? remainingForecast(ref.sim, prog,idle,stop) : null;
    const updated = t.tracking && ref && prog !== null
      ? updatedForecast(ref.sim, { fuelGal: t.trip.fuelGal, distanceM: t.trip.distanceM, coveredS: t.trip.coveredS, gapS: t.trip.gapS, routeBaseM:t.trip.routeBaseM }, prog,idle,stop)
      : null;
    const src = s.routeSource;
    const load = src.kind === 'load' ? loads.find((l) => l.id === src.loadId) ?? null : null;
    const saved = src.kind === 'load' && !updated ? fuel.record(src.loadId) : null;
    const base: Metric[] = buildMetrics({
      reference: ref, impact: f.impact, live: t.live, liveOn, updated, remaining, dieselPrice: price,
      computing: f.status === 'computing' || f.status === 'noProfile',
    });
    const showSaved = saved && !liveOn && load && !isOutdated(saved,load) && saved.addressesHash === addressesHash(load)
      && saved.cruiseMph === settings.get().cruiseMph && s.routes.length && s.tripPlannedM === null && s.activeRouteIndex === 0;
    metrics.update(showSaved ? savedMetrics(base,saved) : base, qualityIndicator(ref, t.live));
    const scenario = f.scenario;
    const stops = scenario?.behavior.stoppedSPerM;
    const stopText = stops == null ? 'Stop duration unknown' : `Estimated stops ${Math.round(stops * distance / 60)} min`;
    const arrival = ref && stops != null && !liveOn ? new Date(Date.now() + (ref.timeS + stops * distance)*1000).toLocaleString() : null;
    summary.hidden = !ref?.complete;
    summary.textContent = showSaved ? `Saved plan · all miles including ${saved.deadheadMiles.toFixed(0)} empty mi`
      : `${scenario?.promoted ? 'Personalized' : 'Generic'} route · ${(idle*distance).toFixed(1)} gal planned idle · ${stopText}${arrival ? ' · Leaving now, estimated arrival ' + arrival : ''}`;
    if (s.tripPlannedM !== null && s.liveMode === 'gps' && load && ref?.complete && f.forecastId && f.forecastId !== rerouteId) {
      const id = rerouteId = f.forecastId;
      const modelSignature = resolveProfile(settings.get(),calib).signature;
      const now = Date.now();
      void import('../history/reroute').then(m => m.recordReroute(load.id,id,modelSignature,ref.sim,price,now)).catch(() => undefined);
    }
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
  const unsubRouteSource = store.subscribe(['routeSource'], () => { syncProfile(); forecast.refresh(); refreshLoads(); });
  if (store.get().routeSource.kind === 'load') refreshLoads();
  render();

  return {
    el,
    forecast,
    attach(push) { nowPush = push; },
    // the live estimator runs while the Fuel now screen is showing (or a trip is tracked)
    setActive(on) {
      active = on;
      truck.set({ pageActive: active });
      if (on) { if (!loadsAsked || !loads.length) refreshLoads(); render(); }
    },
    destroy() {
      for (const u of unsubs) u();
      unsubSettings();
      unsubCalib();
      unsubRouteSource();
      forecast.dispose();
      el.remove();
    },
  };
}
