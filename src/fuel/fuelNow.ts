// Today → Fuel now: the current route's fuel cards (the planned fuel and cost, used and still to burn while driving,
// speed against fuel, route comparison, the last fill-up). It was part of the old Trips page, whose shell went with
// Weeks Part 12; the fill-ups and the recorded days are under Weeks → Data. Wraps the existing truck pieces.
import { currentDieselPrice } from './currentPrice';
import { TANK } from '../config';
import '../styles/fuel.css';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { addressesHash, isOutdated, loadGrossLb, planWeather } from '../loads/fuelRecord';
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
import { destinationTime } from '../history/arrival';
import { compareRoutes, type RoutePrediction } from './alternatives';
import { historyScope } from '../history/scope';
import { budget } from '../history/budget';
import { savedMetrics } from './savedMetrics';
import { tankLevel } from './tankLevel';
import { tankHero } from './tankHero';
import { weatherNote } from './routeFuel';
import { createRoutesForecast } from '../weather/routesForecast';
import { leaveTs, type LeaveSource } from '../tolls/leave';
import { sharedRouteWeather } from '../weather/sharedRouteWeather';
import { placeName, placeOf } from '../loads/summary';
import type { FactSample } from '../work/dayFacts';

/** What the saved plan says about the weather it drove through. */
const PLAN_WX = { weather: ' · with the weather forecast', still: ' · no weather forecast for its days', before: '' } as const;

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
  /** The route's weather for the forecast (absent: still air). */
  weather?: import('./routeWeatherFeed').RouteWeatherFeed;
  /** When the planned trip starts (absent: now). */
  leave?: LeaveSource;
  /** The recorded minute samples (the work model's track) for the fuel in the tank; none: the row says it is not known. */
  track?(): Promise<readonly FactSample[] | null>;
}

/** The current route's fuel cards, shown by Today's Fuel now screen: it says where screens are pushed and when it is on screen. */
export interface FuelNow {
  el: HTMLElement;
  predictions(): ReadonlyMap<import('../types').Route,RoutePrediction>;
  observeRoutes(fn: () => void): () => void;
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

  const fillupStore = deps.fillupStore ?? sharedFillups();
  let lastIdle = 0;
  const forecast = createForecast({ store, settings, getProfile, client: deps.client, ...(deps.weather ? { weather: deps.weather } : {}),
    idlePerM: scenario => (lastIdle = budget(fillupStore.all(),Date.now(),scenario).selected) });
  let predictions = new Map<import('../types').Route,RoutePrediction>();
  const listeners = new Set<() => void>();
  const stopComparing = compareRoutes(store,forecast,getProfile,() => settings.get().cruiseMph,values => {
    predictions = values;
    for (const fn of listeners) fn();
  }, deps.weather ? createRoutesForecast({ shared: sharedRouteWeather() }) : undefined, deps.leave);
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

  let loadsAsked = false;
  const refreshLoads = (): void => {
    void deps.loads().then((l) => { const old = getProfile().massKg; loads = l; loadsAsked = true; if (getProfile().massKg !== old) { syncProfile(); forecast.refresh(); } schedule(); }, () => { loadsAsked = true; });
  };

  // the recording since the last full fill-up, for the fuel in the tank: read when the screen opens and every few minutes
  let samples: readonly FactSample[] | null = null;
  let samplesAt = 0;
  const refreshTrack = (): void => {
    if (!deps.track || Date.now() - samplesAt < TANK.refreshMs) return;
    samplesAt = Date.now();
    void deps.track().then((s) => { samples = s; schedule(); }, () => undefined);
  };
  const summary = h('p',{class:'ns-note',hidden:true});
  cards.foot.prepend(summary);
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
    const showSaved = saved && (!saved.forecastId || saved.forecastId === f.forecastId) && !liveOn && load && !isOutdated(saved,load) && saved.addressesHash === addressesHash(load)
      && saved.cruiseMph === settings.get().cruiseMph && s.routes.length && s.tripPlannedM === null && s.activeRouteIndex === 0;
    metrics.update(showSaved ? savedMetrics(base,saved) : base, qualityIndicator(ref, t.live));
    const scenario = f.scenario;
    const stops = scenario?.promoted ? scenario.behavior.stoppedSPerM : null;
    const stopText = stops == null ? 'Stop duration unknown' : `Estimated stops ${Math.round(stops * distance / 60)} min`;
    const arrival = ref && stops != null && !liveOn ? destinationTime(leaveTs(deps.leave?.get() ?? null, Date.now()) + (ref.timeS + stops * distance)*1000,load?.delivery) : null;
    const detail = scenario?.behavior;
    const evidence = detail && detail.source !== 'default' ? ` · ${detail.tripCount} ${detail.source === 'lane' ? 'same-lane' : 'comparable'} trips${scenario?.promoted ? '' : ' (learning)'}` : '';
    summary.dataset.forecastId = f.forecastId ?? '';
    summary.hidden = !ref?.complete;
    summary.textContent = showSaved ? `Saved plan · all miles including ${saved.deadheadMiles.toFixed(0)} empty mi${PLAN_WX[planWeather(saved)]}${evidence}`
      : `${scenario?.promoted ? 'Personalized' : 'Generic'} route · ${(idle*distance).toFixed(1)} gal planned idle · ${stopText}${f.weather ? ` · ${weatherNote(f.weather)}` : ''}${evidence}${arrival ? ' · Travel estimate without required breaks or appointments ' + arrival : ''}`;
    const revision = s.tripPlannedM !== null ? 'reroute' : 'late';
    if (s.liveMode !== 'gps') rerouteId = '';
    if (s.liveMode === 'gps' && load && ref?.complete && f.forecastId && !s.progress?.offRoute &&
        prog !== null && prog >= 0 && prog < distance && (revision === 'reroute' || prog > 0)) {
      const scope = historyScope();
      const id = JSON.stringify([scope,load.id,revision,f.forecastId]);
      if (scope && id !== rerouteId) {
        rerouteId = id;
        const modelSignature = resolveProfile(settings.get(),calib).signature;
        const now = Date.now(), signature = f.forecastId;
        void import('../history/reroute').then(m => m.recordReroute(load.id,signature,modelSignature,ref.sim,price,now,revision,prog,scope)).catch(() => undefined);
      }
    }
    const priced = (s: NonNullable<typeof raw>) => {
      const fuelGal = s.fuelGal + s.sim.totals.distanceM * idle;
      return { ...s, fuelGal, mpg:fuelGal>0 ? s.sim.totals.distanceM/M_PER_MILE/fuelGal : null };
    };
    const comparison = { ...f,reference:ref,scenarios:f.scenarios.map(priced),selected:f.selected ? priced(f.selected) : null };
    speed.update(comparison);
    compare.update(comparison);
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
    const tank = tankLevel(fillupStore.all(), samples, Date.now());
    // the fuel for the rest of the route on the map: the rest of it while the drive is followed, else all of it
    const aheadGal = !ref?.complete || noRoute ? null : remaining?.covered ? remaining.remainingFuelGal : prog === null || !liveOn ? gal : null;
    const to = placeOf(load?.delivery);
    const place = to ? placeName(to) : '';
    cards.setTank(tankHero(tank, aheadGal, place), tank?.fullAt ?? null);
    cards.setLastFillup(last ? { place: placeText(last.location), when: whenLabel(last, new Date()), total: usdCents(last.totalUsd), gallons: `${Math.round(last.gallons)} gal` } : null);
  };
  const schedule = (): void => {
    if (active) refreshTrack();
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  };
  const unsubs = [
    forecast.subscribe(schedule), fillupStore.subscribe(() => {
      // A price-only update redraws costs. A changed engine-hour budget changes forecast identity.
      if (store.get().routes.length && budget(fillupStore.all(), Date.now(), forecast.get().scenario).selected !== lastIdle) forecast.refresh();
      schedule();
    }), truck.subscribe(schedule), settings.subscribe(schedule), fuel.subscribe(() => {
      if (store.get().routeSource.kind === 'load' && loads.length) refreshLoads();
      schedule();
    }),
    store.subscribe(['progress', 'liveMode', 'routes', 'activeRouteIndex', 'profile', 'routeSource'], schedule),
  ];
  const unsubRouteSource = store.subscribe(['routeSource'], () => { syncProfile(); forecast.refresh(); refreshLoads(); });
  if (store.get().routeSource.kind === 'load') refreshLoads();
  render();

  return {
    el,
    predictions: () => predictions,
    observeRoutes(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    forecast,
    attach(push) { nowPush = push; },
    // the live estimator runs while the Fuel now screen is showing (or a trip is tracked)
    setActive(on) {
      active = on;
      truck.set({ pageActive: active });
      if (on) { if (!loadsAsked || !loads.length) refreshLoads(); refreshTrack(); render(); }
    },
    destroy() {
      for (const u of unsubs) u();
      unsubSettings();
      unsubCalib();
      unsubRouteSource();
      stopComparing();
      forecast.dispose();
      el.remove();
    },
  };
}
