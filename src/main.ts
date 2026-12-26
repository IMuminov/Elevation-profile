import './styles/base.css';
import './styles/tokens.css';
import './styles/components.css';
import './styles/theme.css';
import { applyTheme, followDeviceTheme } from './util/theme';
import './styles/nav.css';
import './styles/native.css';
import './styles/charts.css';
import './styles/mappage.css';
import './styles/motion.css';
import './styles/glass.css';
import { applyGlass } from './util/glass';
import { mountGlassLens } from './ui/glassLens';
import { AUTO_DRIVE, FX, WORK } from './config';
import { sampleElevation } from './elevation/sampler';
import { startLiveController } from './live/controller';
import { startAutoReroute } from './live/autoReroute';
import { startProfileController } from './profile/controller';
import { mountShell } from './nav/shell';
import { lazyPage, takeTelegramLogin } from './nav/startup';
import type { BasemapState, MapBootDeps } from './map/boot';
import type { ProfileSync } from './map/profileSync';
import { warmMapNetwork } from './map/warmup';
import { loadUPlot } from './chart/profileChart';
import { opensElevation, resolvePage, tabFromUrl } from './nav/tabs';
import { registerServiceWorker, updateWebApp } from './pwa';
import { sharedFx } from './money/fx';
import { startRoutingController } from './routing/controller';
import { startPersistence } from './state/persist';
import { createStore, defaultState, loadSettings, saveSettings } from './state/store';
import { isCompact, mountCompactFlag } from './ui/compact';
import { mountZoomGuard } from './ui/zoomGuard';
import { createDriveBar } from './ui/driveBar';
import { createWeatherNowService } from './weather/nowService';
import { startDriveStart } from './ui/driveStart';
import { createElevationCard } from './ui/elevationCard';
import { h, qs } from './ui/dom';
import { mountLayout } from './ui/layout';
import { createLiveLoadBanner } from './ui/liveLoadBanner';
import { createMapMenu } from './ui/mapMenu';
import { createModeBox } from './ui/modeBox';
import { createRouteCard } from './ui/routeCard';
import { mountChartFold } from './ui/chartFold';
import { createRouteFuelSource } from './fuel/routeFuelSource';
import { mountProfilePanel } from './ui/profilePanel';
import { mountRoutePanel } from './ui/routePanel';
import { sharedTextOf } from './entry/loadText';
import { onEvent } from './native/bridge';
import { checkAppNow, startUpdateNotice } from './native/updateNotice';
import { setAppRefresh } from './ui/appRefresh';
import type { ChangeKind } from './sync/types';
import { loadsCopy, onOutboxSent, sharedOutbox, startSync } from './sync/shared';
import { leaveSource } from './tolls/leave';
import { startTollController } from './tolls/controller';
import { createTollStore } from './tolls/state';
import { createWeatherCompare } from './weather/compareService';
import { createRouteClimbs } from './profile/routeClimbs';
import { createRoutesForecast } from './weather/routesForecast';
import { sharedRouteWeather } from './weather/sharedRouteWeather';
import { removeRetiredData } from './state/removedData';
import { toast } from './ui/toast';

declare global {
  interface Window {
    __store?: ReturnType<typeof createStore>;
    __map?: import('maplibre-gl').Map;
    __sample?: typeof sampleElevation;
    __live?: import('./live/controller').LiveController;
    __outbox?: { add(kind: string, path: string, body: unknown): Promise<void> };
  }
}

applyTheme();
followDeviceTheme();
applyGlass();
mountGlassLens();
mountZoomGuard();
mountCompactFlag();

const store = createStore({ ...defaultState(), ...loadSettings() });
// once per device: what a removed feature had saved
try { void removeRetiredData(localStorage, typeof indexedDB === 'undefined' ? null : indexedDB); } catch { /* storage blocked */ }
store.subscribe(
  ['units', 'routingProvider', 'orsApiKey', 'terrain', 'lookaheadMeters', 'alertsEnabled', 'smoothing', 'vehicle', 'mapMode'],
  (s) => saveSettings(s),
);
const debug = import.meta.env.DEV || new URLSearchParams(location.search).has('debug');
if (debug) {
  window.__store = store;
  window.__sample = sampleElevation;
  // test-only: nothing in the app creates a change yet (phases 10 and 11 do); this lets the e2e tests add one
  window.__outbox = { add: async (kind, path, body) => { await sharedOutbox().add(kind as ChangeKind, path, body); } };
}
startSync();
// text shared to the app from another app (PLAN §6.3): the Add a load sheet opens with it, whichever page is showing
onEvent('share.text', (data) => {
  const text = sharedTextOf(data);
  if (text) void import('./entry/loadSheet').then((m) => m.openLoadSheet({ text }));
});
onOutboxSent(() => { void loadsSvc().then((s) => s.refresh({ fresh: true })); }); // a read that predates the send would undo it

registerServiceWorker();
startUpdateNotice(); // inside the Android app only: "A new version of the app is ready"
// the dollar → so'm rate for the Today counters: fetched as the app opens, then again once a day (kept on this device)
void sharedFx().refresh();
window.setInterval(() => void sharedFx().refresh(), FX.recheckMs);

// ---- 1. planning and driving logic: independent of the map ----------------------------------------------
const uiRoot = qs('#ui-root');
const tolls = createTollStore();
const routing = startRoutingController(store, { onAvoid: (avoid) => tolls.set({ avoid }), onMore: (more) => tolls.set({ more }) });
startTollController(store, tolls); // tariffs load lazily, only for the area of a route
const profileCtl = startProfileController(store);
const live = startLiveController(store);
// off the route while driving with GPS: a new route from here to the stops ahead (the profile stays on screen meanwhile)
const autoReroute = startAutoReroute({ store, routing, profiles: profileCtl });
window.__live = live;

let mapRef: import('maplibre-gl').Map | null = null;
let syncRef: ProfileSync | null = null;
const sync: ProfileSync = {
  flyToDistance: (d) => syncRef?.flyToDistance(d),
  fitSection: (seg) => syncRef?.fitSection(seg),
};
let settings: Promise<{ open(): void }> | null = null;
const openSettings = () => {
  settings ??= import('./ui/settingsDialog').then((m) => m.createSettingsDialog(store));
  void settings.then((d) => d.open());
};

// Weeks and Today are separate lazy chunks, mounted on first visit and then only hidden, so the map, GPS and trip
// state survive tab switches. The shell (src/nav/shell.ts) shows and hides the pages.
// One fuel service for the app: the background estimates of the loads and Fuel now read the same saved records.
let fuelP: Promise<import('./loads/fuelService').FuelView & { job: import('./loads/fuelJob').FuelJob }> | null = null;
const ensureFuel = () => (fuelP ??= import('./loads/fuelService').then((f) => f.createFuelService(store)));
// One loads service too: Weeks, Today and the live-load banner read the loads the bot saved through it.
let loadsP: Promise<import('./loads/service').LoadsService> | null = null;
// The bot keeps the corrections, trip records, costs and day facts too (Weeks Part 10): every read hands them to the sync.
let syncP: Promise<import('./work/sync').WorkSync> | null = null;
const workSync = () => (syncP ??= import('./work/appSync').then((m) => m.createAppSync()));
const loadsSvc = () => (loadsP ??= Promise.all([import('./loads/service'), ensureFuel(), workSync()]).then(([m, fuel, sync]) =>
  m.createLoadsService({ fuel, work: { hydrate: (w) => { void sync.hydrate(w).catch(() => undefined); } }, cache: loadsCopy, outbox: sharedOutbox() })));
// Pull to refresh on any page: the loads again from the bot, and a newer web version (reloads into it) or app build
setAppRefresh(async () => {
  const [, reloading] = await Promise.all([loadsSvc().then((s) => s.refresh()), updateWebApp()]);
  if (!reloading) await checkAppNow();
});
const savedLoads = async (): Promise<import('./loads/api').Load[]> => (await loadsSvc()).ready();
const loggedIn = (): Promise<boolean> => import('./loads/auth').then((a) => a.loadAuth() !== null);
let truckApp: Promise<import('./truck/ui/mount').TruckApp> | null = null;
const ensureTruck = () => (truckApp ??= Promise.all([import('./truck/ui/mount'), ensureFuel()]).then(([m, fuel]) => m.mountTruck(store, {
  fuel,
  leave: leaveSource(tolls),
  loads: savedLoads,
  showMap: () => shell.go('map'),
  showFillups: () => { shell.go('weeks'); void weeksPage().then((p) => p.openData('fillups')); },
  debug,
  // the recording since the last fill-up (the fuel in the tank); logged out or no days yet: none
  track: async () => (await workSvc()).get().track?.samples ?? null,
})));
// "Open the route on the Map" on a trip (Weeks, Today): geocode the stops, fill the waypoints, then switch to the Map page.
const showLoadRoute = (load: import('./loads/api').Load): void => {
  void Promise.all([import('./loads/openRoute'), import('./geocode/photon')])
    .then(([r, g]) => r.openLoadRoute(load, { store, search: (q) => g.searchPlaces(q), showMap: () => { skipAutoOnce = true; shell.go('map'); }, toast: (m) => toast(m, { type: 'error' }) }))
    .catch(() => toast('The route could not be set', { type: 'error' }));
};
// The pipeline (docs/WEEKS_TRIPS_PLAN.md §5.2): the truck phone's days into day facts, with no hand work. It starts a
// little after the app opens (when logged in) and runs again after every bot read.
let pipeP: Promise<import('./work/appPipeline').AppPipeline> | null = null;
const pipeline = () => (pipeP ??= Promise.all([import('./work/appPipeline'), loadsSvc()]).then(([m, svc]) => m.createAppPipeline(svc)));
// One work model for the app (docs/WEEKS_TRIPS_PLAN.md I5): Weeks and Today read it; rebuilt when a source changes.
let workP: Promise<import('./work/service').WorkService> | null = null;
const workSvc = () => (workP ??= Promise.all([import('./work/service'), import('./fuel/fillupStore'), import('./money/costs'), import('./money/settlement'), ensureFuel(), loadsSvc(), pipeline(), import('./work/enrichStore'), import('./work/editsStore'), import('./loads/mileage')])
  .then(([w, fs, cs, ss, fuel, svc, pipe, es, eds, ml]) => {
    const mileage = ml.sharedMileage();
    const truckOf = (log: import('./loads/mileage').MileageLog) => ({ swaps: log.swaps.map((s) => s.ts), offTruck: log.offTruck });
    let truck = truckOf(mileage.get());
    const fillups = fs.sharedFillups(), costs = cs.sharedCostStore(), settlements = ss.sharedSettlements(), enrich = es.sharedEnrichStore(), edits = eds.sharedEditsStore(), seen = eds.sharedSeenStore();
    const work = w.createWorkService({
      edits: { get: () => edits.all(), subscribe: (fn) => edits.subscribe(fn) },
      seen: { get: () => seen.all(), subscribe: (fn) => seen.subscribe(fn), set: (id, m) => seen.set(id, m) },
      enrich: { get: () => enrich.all(), subscribe: (fn) => enrich.subscribe(fn) },
      facts: { get: () => pipe.facts.current(), subscribe: (fn) => pipe.facts.subscribe(fn) },
      places: { get: () => pipe.pipeline.places(), subscribe: (fn) => pipe.pipeline.subscribe(fn) },
      loads: { get: () => svc.current(), subscribe: (fn) => svc.subscribe(fn) },
      fillups: { get: () => fillups.all(), subscribe: (fn) => fillups.subscribe(fn) },
      costs: { get: () => costs.get(), subscribe: (fn) => costs.subscribe(fn) },
      settlements: { get: () => settlements.all(), subscribe: (fn) => settlements.subscribe(fn) },
      estimates: { get: () => fuel.lookupRecords(), subscribe: (fn) => fuel.subscribe(fn) },
      // a reading saved does not rebuild the model: only a truck change or a time not in the truck does
      truck: { get: () => truck, subscribe: (fn) => mileage.subscribe(() => { const next = truckOf(mileage.get()); if (JSON.stringify(next) !== JSON.stringify(truck)) { truck = next; fn(); } }) },
    });
    // the fuel plan's idle uses the engine time the recorded work knows for each fill-up interval
    void import('./fuel/idlePlan').then(({ publishEngineTimes }) => {
      const publish = () => publishEngineTimes(work.get().engine);
      work.subscribe(publish);
      publish();
    }).catch(() => undefined);
    // Part 9: the fuel model, terrain and weather of each closed trip and gap, in the background (its own chunk)
    void import('./work/appEnrich').then((m) => m.startEnrich({ work, pipe, store: enrich, fillups })).catch(() => undefined);
    return work;
  }));
let weeksP: Promise<import('./weeks-page/page').WeeksPage> | null = null;
const weeksPage = () => (weeksP ??= Promise.all([import('./weeks-page/page'), import('./fuel/fillupStore'), import('./money/costs'), import('./money/settlement'), loadsSvc(), workSvc(), pipeline(), import('./work/editsStore'), ensureFuel()])
  .then(([m, fs, cs, ss, service, work, pipe, eds, fuel]) => m.mountWeeksPage(qs('#app'), {
    service, work, fuel, edits: eds.sharedEditsStore(), fillups: fs.sharedFillups(), costs: cs.sharedCostStore(), settlements: ss.sharedSettlements(), pipeline: pipe.pipeline,
    showSettings: () => shell.go('settings'), showMap: () => shell.go('map'), onShowRoute: showLoadRoute,
  })));
// Log: Fill-ups (price, MPG, the states the diesel is bought in).
const logPage = () => Promise.all([import('./log-page/page'), import('./fuel/fillupStore'), loadsSvc()]).then(([m, fs, service]) => m.mountLogPage(qs('#app'), {
  service, fillups: fs.sharedFillups(), showSettings: () => shell.go('settings'), showLogin: () => shell.go('weeks'),
}));
// Settings → Driving habits (Android app only): what it reads. The planned route is the load's route on the map, when
// one is there; none is asked for.
const habitsDeps: import('./driver-page/source').HabitsAppDeps = {
  loads: loadsSvc, work: workSvc, pipeline, units: () => store.get().units, showLogin: () => shell.go('weeks'),
  route: () => {
    const s = store.get(), coords = s.routes[s.activeRouteIndex]?.coordinates;
    if (s.routeSource.kind !== 'load' || !coords) return null;
    const pts = s.profile?.points;
    return { loadId: s.routeSource.loadId, coords, profile: pts ? { d: pts.map((p) => p.d), e: pts.map((p) => p.e), g: pts.map((p) => p.grade) } : null };
  },
};
// Opening the Map during a live load puts that load's route on the map (never over a route the user made).
let autoRouting = false;
let skipAutoOnce = false; // the user just asked for a particular load's route: do not swap it for the live load's
const autoLiveRoute = (startup = false): void => {
  if (skipAutoOnce && !startup) { skipAutoOnce = false; return; }
  if (autoRouting || !startup && store.get().routeSource.kind === 'user' && store.get().waypoints.length >= 2) return;
  autoRouting = true;
  // logged out there are no loads: skip the loads, fuel and geocoding code (about 15 chunks) entirely
  void loggedIn()
    .then((yes) => yes ? Promise.all([import('./loads/autoRoute'), import('./loads/openRoute'), import('./geocode/photon'), import('./loads/autoNav')]) : null)
    .then(async (mods) => {
      if (!mods) return;
      const [a, r, g, n] = mods;
      const load = await a.autoLoadLiveRoute({
        store, now: () => Date.now(), startup,
        loads: savedLoads,
        open: (l) => r.openLoadRoute(l, { store, search: (q) => g.searchPlaces(q), showMap: () => undefined, toast: (m) => toast(m, { type: 'error' }) }),
      });
      autoRouting = false;
      // app start (first open or reload) during a live load: begin live navigation on its route, once more than
      // AUTO_DRIVE.pickupRadiusM from the pickup
      if (!startup || !load || !(await n.waitForLoadProfile({ store, loadId: load.id }))) return;
      if (store.get().liveMode !== 'off') return;
      // still near the pickup: the driver is planning (weather, tolls, climb) and starts driving with the button
      const here = await import('./entry/geo').then((g) => g.browserHere(AUTO_DRIVE.hereTimeoutMs)).catch(() => null);
      const pickup = store.get().waypoints[0]?.lngLat ?? null;
      if (!n.mayAutoDrive(here ? [here.lng, here.lat] : null, pickup)) return;
      const src = store.get().routeSource;
      if (store.get().liveMode !== 'off' || src.kind !== 'load' || src.loadId !== load.id) return;
      // only bring up the elevation graph when the app opened on the map (not on Today or Weeks)
      const onMap = shell.tab() === 'map';
      window.dispatchEvent(new CustomEvent('ep:start-nav', { detail: { showElevation: onMap } }));
    })
    .catch(() => undefined)
    .finally(() => { autoRouting = false; });
};
takeTelegramLogin();
window.setTimeout(() => { void loggedIn().then((yes) => (yes ? pipeline().then((p) => p.pipeline.run()) : undefined)).catch(() => undefined); }, WORK.pipeline.startDelayMs);
try {
  // a trip that was being tracked when the app closed keeps tracking: start the estimator in the background
  if (localStorage.getItem('ep:truck:v1')?.includes('"tracking":true')) void ensureTruck();
} catch {
  /* storage unavailable */
}

const routePanel = mountRoutePanel(uiRoot, {
  store,
  getMap: () => mapRef,
  openSettings,
  retry: () => routing.reroute(),
});
const profilePanel = mountProfilePanel(uiRoot, {
  store,
  sync,
  retry: () => store.set({ routes: [...store.get().routes] }),
  cancel: () => profileCtl.cancel(),
});
// Hide / Show the chart under the map while planning (iPad and computer)
mountChartFold(store, qs('#app'), profilePanel.parts.header.querySelector<HTMLElement>('.pp-head-actions')!);
startDriveStart(store, live);
// while driving: a slim column of temperature, wind, grade and weather warning signs, and the off-route notice
const { bar: driveBar, notice: driveNotice } = createDriveBar(store, {
  rerouteNow: () => autoReroute.now(),
  // the weather where the truck is (the GPS fix; no one-off browser position needed while driving)
  weather: createWeatherNowService({ position: async () => store.get().position?.lngLat ?? null }),
});
// the Map page's two views (Route · Elevation): their cards are built once, shown by `store.mapMode`
const menu = createMapMenu(store);
// the Route card's fuel: the fill-ups' MPG at once, the truck model's forecast once its chunk is loaded (it is loaded
// as soon as a route is on the map)
const routeFuel = createRouteFuelSource();
const elevationCard = createElevationCard({ store, showStretch: profilePanel.showStretch, showPoint: profilePanel.showPoint });
const wantTruck = (s: { routes: unknown[] }): void => {
  if (s.routes.length) void ensureTruck().then((t) => { routeFuel.attachForecast(t.forecast, t.now); elevationCard.attachForecast(t.forecast); }).catch(() => undefined);
};
store.subscribe(['routes'], wantTruck);
wantTruck(store.get());
// the weather along every route found, for comparing them (one forecast call for all; the active route's places come
// from the forecast the Weather screen already has)
const routeWx = createWeatherCompare({ store, tolls, forecast: createRoutesForecast({ shared: sharedRouteWeather() }), name: (p) => import('./geocode/photon').then((m) => m.reverseCity(p)) });
// the climb of every route found, for comparing them (the selected route's from its chart, the others after it)
const routeClimbs = createRouteClimbs(store);
const modeBox = createModeBox(store, { route: createRouteCard(store, tolls, routeFuel, routeWx, routeClimbs), elevation: elevationCard.el });
const banner = createLiveLoadBanner({ store, loads: savedLoads, showLoads: () => shell.go('weeks') });
const layout = mountLayout({ uiRoot, routePanel, profile: profilePanel, driveBar, driveNotice, store, menu, modeBox, banner, getMap: () => mapRef });
startPersistence(store);
// the elevation chart's library is its own chunk: fetch it as soon as there is a route whose profile it will draw
const wantChart = (s: { routes: unknown[] }) => { if (s.routes.length) void loadUPlot().catch(() => undefined); };
store.subscribe(['routes'], wantChart);
wantChart(store.get());
// First open or reload during a live load: route it (replacing the restored last route) and start live navigation
// (unless still near the pickup).
// Started before the shell so the Map page's own auto-route (onMapShown) does not run a second time.
autoLiveRoute(true);
// an address from before the regrouping (`?tab=elevation`) opens the Map on its Elevation view
if (opensElevation(location.href)) store.set({ mapMode: 'elevation' });
const shell = mountShell({
  app: qs('#app'),
  pages: {
    today: lazyPage('Today', () => Promise.all([import('./today/page'), ensureFuel(), loadsSvc()]).then(([m, fuel, svc]) => m.mountTodayPage(qs('#app'), {
      store, service: svc, fuel, showMoney: () => shell.go('weeks'), showSettings: () => shell.go('settings'), showMap: () => shell.go('map'),
      openLoad: (id) => { shell.go('weeks'); void weeksPage().then((p) => p.showTrip(id)); },
      openWeek: (monday) => { shell.go('weeks'); void weeksPage().then((p) => p.showWeek(monday, true)); },
      openRoute: showLoadRoute,
      openData: (item) => { shell.go('weeks'); void weeksPage().then((p) => p.openData(item)); },
      fuelNow: async () => (await ensureTruck()).now,
      work: workSvc,
    }))),
    weeks: lazyPage('Weeks', weeksPage),
    log: lazyPage('Log', logPage),
    // deferred: on the first show the shell calls this while main.ts is still running
    map: { show: () => { queueMicrotask(startMap); mapRef?.resize(); }, hide: () => undefined },
    settings: lazyPage('Settings', () => import('./settings-page/page').then((m) => m.mountSettingsPage(qs('#app'), { showMoney: () => shell.go('weeks'), habits: habitsDeps, work: () => loggedIn().then((yes) => (yes ? workSvc().then((w) => w.get()) : null)) }))),
  },
  onMapShown: () => { requestAnimationFrame(() => mapRef?.resize()); autoLiveRoute(); },
  // a phone showing the graph over the map: the Map item brings the map back
  onReselect: (t) => { if (t === 'map' && isCompact() && store.get().mapMode === 'elevation') store.set({ mapMode: 'route' }); },
});
window.addEventListener('ep:go', (e) => {
  const t = (e as CustomEvent<unknown>).detail;
  const tab = typeof t === 'string' ? resolvePage(t) : null;
  if (tab) shell.go(tab);
});
// Start driving on a phone (the Route card's button, or the app opening during a live load): driving shows the
// Elevation view. A wider screen keeps the map with the chart under it (src/ui/layout.ts).
window.addEventListener('ep:start-nav', (e) => {
  const d = (e as CustomEvent<unknown>).detail;
  const show = !(typeof d === 'object' && d !== null && 'showElevation' in d && d.showElevation === false);
  if (show && isCompact() && store.get().profile) { store.set({ mapMode: 'elevation' }); shell.go('map'); }
});
// Fuel estimates are calculated in the background whatever page is showing: fetch the loads once, after the page has
// settled, when the app did not open on Weeks or Today (which fetch them themselves).
if (tabFromUrl(location.href) !== 'weeks' && tabFromUrl(location.href) !== 'today') window.setTimeout(() => {
  // Settings and Map can be the first page after a reload. Start the same work
  // subscription here so both have the recorded work's engine times.
  void loggedIn().then(async (yes) => {
    if (yes) await Promise.allSettled([savedLoads(), workSvc()]);
  }).catch(() => undefined);
}, 3000);

// ---- 2. the map: starts at once, attaches to the same store when ready ----------------------------------
const mapStatus = h('div', { class: 'map-status', role: 'status', hidden: true });
qs('#app').append(mapStatus);
const showBasemap = (s: BasemapState) => {
  mapStatus.hidden = s !== 'failed';
  if (s === 'failed') {
    mapStatus.replaceChildren(
      h('span', null, 'Basemap unavailable — terrain, route and planner still work.'),
      h('button', { type: 'button', class: 'pp-btn', onclick: () => handle?.retryBasemap() }, 'Retry map'),
    );
  }
};
// The map (MapLibre, ~300 KB gzipped, and several MB of tiles) starts the first time the Map page is shown: nothing of
// it is fetched or run behind Today. The service worker keeps its code, so later first switches are quick.
let handle: { retryBasemap(): void } | null = null;
let mapBoot: Promise<typeof import('./map/boot')> | null = null;
const loadMapCode = () => (mapBoot ??= Promise.all([import('./map/boot'), import('maplibre-gl/dist/maplibre-gl.css')]).then(([m]) => m));
let mapStarted = false;
function startMap(): void {
  if (mapStarted) return;
  mapStarted = true;
  const style = warmMapNetwork(); // in parallel with MapLibre's download
  const deps: Omit<MapBootDeps, 'container'> = {
    uiRoot,
    store,
    tolls,
    onBasemap: showBasemap,
    onReady: (s) => {
      syncRef = s;
      layout.mapReady();
      document.documentElement.dataset.mapReady = '1'; // map interactions are wired (tests wait on this)
    },
  };
  loadMapCode()
    .then((m) => {
      const h = m.bootMap({ container: qs('#map'), style, ...deps });
      handle = h;
      mapRef = h.map;
      window.__map = h.map;
      requestAnimationFrame(() => h.map.resize());
    })
    .catch((err: unknown) => {
      console.error(err);
      mapStarted = false; // the next visit to the Map tries again
      mapBoot = null;
      toast('The map could not start on this device — planning and elevation still work', { type: 'error' });
    });
}
if (shell.tab() === 'map') startMap();
