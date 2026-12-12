import 'maplibre-gl/dist/maplibre-gl.css';
import { GradeSignControl } from './map/gradeSignControl';
import './styles/gradeSign.css';
import './styles/base.css';
import './styles/tokens.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/theme.css';
import { applyTheme } from './util/theme';
import './styles/workspace.css';
import './styles/tolls.css';
import './styles/nav.css';
import './styles/native.css';
import './styles/charts.css';
import './styles/mapmodes.css';
import './styles/graphfocus.css';
import './styles/immersive.css';
import { DEFERRED_EXTRAS_MS, FX } from './config';
import { sampleElevation } from './elevation/sampler';
import { startLiveController } from './live/controller';
import { startAutoReroute } from './live/autoReroute';
import { mountContours } from './map/contours';
import { createMap, type BasemapState } from './map/createMap';
import { mountInspectPopup } from './map/inspectPopup';
import { allowTerrain3d } from './map/layers';
import { mountLegend } from './map/legend';
import { mountLiveLayer } from './map/liveLayer';
import { mountMarkers } from './map/markers';
import { mountProfileSync, type ProfileSync } from './map/profileSync';
import { mountRouteLayer } from './map/routeLayer';
import { mountTollLayer } from './map/tollLayer';
import { mountTripTrackLayer } from './map/tripTrackLayer';
import { TerrainControl } from './map/terrainControls';
import { ImmersiveControl } from './map/immersiveControl';
import { startProfileController } from './profile/controller';
import { mountShell, type PageHandle } from './nav/shell';
import { opensElevation, resolveTab, tabFromUrl } from './nav/tabs';
import { registerServiceWorker } from './pwa';
import { sharedFx } from './money/fx';
import { startRoutingController } from './routing/controller';
import { startPersistence } from './state/persist';
import { createStore, defaultState, loadSettings, saveSettings } from './state/store';
import { isCompact, mountCompactFlag } from './ui/compact';
import { createAheadPanel } from './ui/aheadPanel';
import { h, qs } from './ui/dom';
import { mountLayout } from './ui/layout';
import { createLiveLoadBanner } from './ui/liveLoadBanner';
import { createMapMenu } from './ui/mapMenu';
import { createModeBox } from './ui/modeBox';
import { createRouteSummary } from './ui/routeSummary';
import { createLiveControls } from './ui/liveControls';
import { mountProfilePanel } from './ui/profilePanel';
import { mountRoutePanel } from './ui/routePanel';
import { createTollPanel } from './ui/tollPanel';
import { startTollController } from './tolls/controller';
import { createTollStore } from './tolls/state';
import { createStatsStrip } from './ui/statsStrip';
import { toast } from './ui/toast';

declare global {
  interface Window {
    __store?: ReturnType<typeof createStore>;
    __map?: import('maplibre-gl').Map;
    __sample?: typeof sampleElevation;
    __live?: import('./live/controller').LiveController;
  }
}

applyTheme();
mountCompactFlag();

const store = createStore({ ...defaultState(), ...loadSettings() });
store.subscribe(
  ['units', 'routingProvider', 'orsApiKey', 'terrain', 'lookaheadMeters', 'alertsEnabled', 'smoothing', 'vehicle', 'mapMode'],
  (s) => saveSettings(s),
);
const debug = import.meta.env.DEV || new URLSearchParams(location.search).has('debug');
if (debug) {
  window.__store = store;
  window.__sample = sampleElevation;
}

registerServiceWorker();
// the dollar → so'm rate for the Today counters: fetched as the app opens, then again once a day (kept on this device)
void sharedFx().refresh();
window.setInterval(() => void sharedFx().refresh(), FX.recheckMs);

// ---- 1. planning and driving logic: independent of the map ----------------------------------------------
const uiRoot = qs('#ui-root');
const tolls = createTollStore();
const routing = startRoutingController(store, { onAvoid: (avoid) => tolls.set({ avoid }) });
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

// Trips, Money and Today are separate lazy chunks, mounted on first visit and then only hidden, so the map, GPS and trip
// state survive tab switches. The shell (src/nav/shell.ts) shows and hides the pages.
// One fuel service for the app: the background estimates of the loads and the Trips page read the same saved records.
let fuelP: Promise<import('./loads/fuelService').FuelView & { job: import('./loads/fuelJob').FuelJob }> | null = null;
const ensureFuel = () => (fuelP ??= import('./loads/fuelService').then((f) => f.createFuelService(store)));
// One loads service too: Money, Today, Trips and the live-load banner read the loads the bot saved through it.
let loadsP: Promise<import('./loads/service').LoadsService> | null = null;
const loadsSvc = () => (loadsP ??= Promise.all([import('./loads/service'), ensureFuel()]).then(([m, fuel]) => m.createLoadsService({ fuel })));
const savedLoads = async (): Promise<import('./loads/api').Load[]> => (await loadsSvc()).ready();
let truckApp: Promise<import('./truck/ui/mount').TruckApp> | null = null;
const ensureTruck = () => (truckApp ??= Promise.all([import('./truck/ui/mount'), ensureFuel()]).then(([m, fuel]) => m.mountTruck(qs('#app'), store, {
  fuel,
  loads: savedLoads,
  syncFillups: async () => (await loadsSvc()).sync(),
  showMap: () => shell.go('map'),
  showLoads: () => shell.go('money'),
  showSettings: () => shell.go('settings'),
  showTrips: () => shell.go('trips'),
  debug,
})));
// "Show route on map" on a load (Money): geocode the stops, fill the waypoints, then switch to the Map page.
const showLoadRoute = (load: import('./loads/api').Load): void => {
  void Promise.all([import('./loads/openRoute'), import('./geocode/photon')])
    .then(([r, g]) => r.openLoadRoute(load, { store, search: (q) => g.searchPlaces(q), showMap: () => { skipAutoOnce = true; shell.go('map'); }, toast: (m) => toast(m, { type: 'error' }) }))
    .catch(() => toast('The route could not be set', { type: 'error' }));
};
let moneyP: Promise<import('./finance-page/page').MoneyPage> | null = null;
const moneyPage = () => (moneyP ??= Promise.all([import('./finance-page/page'), ensureFuel(), loadsSvc()])
  .then(([m, fuel, service]) => m.mountMoneyPage(qs('#app'), { showSettings: () => shell.go('settings'), service, onShowRoute: showLoadRoute, fuel })));
// Opening the Map during a live load puts that load's route on the map (never over a route the user made).
let autoRouting = false;
let skipAutoOnce = false; // the user just asked for a particular load's route: do not swap it for the live load's
const autoLiveRoute = (startup = false): void => {
  if (skipAutoOnce && !startup) { skipAutoOnce = false; return; }
  if (autoRouting || !startup && store.get().routeSource.kind === 'user' && store.get().waypoints.length >= 2) return;
  autoRouting = true;
  void Promise.all([import('./loads/autoRoute'), import('./loads/openRoute'), import('./geocode/photon'), import('./loads/autoNav')])
    .then(async ([a, r, g, n]) => {
      const load = await a.autoLoadLiveRoute({
        store, now: () => Date.now(), startup,
        loads: savedLoads,
        open: (l) => r.openLoadRoute(l, { store, search: (q) => g.searchPlaces(q), showMap: () => undefined, toast: (m) => toast(m, { type: 'error' }) }),
      });
      autoRouting = false;
      // app start (first open or reload) during a live load: begin live navigation on its route
      if (!startup || !load || !(await n.waitForLoadProfile({ store, loadId: load.id }))) return;
      if (store.get().liveMode !== 'off') return;
      // only bring up the elevation graph when the app opened on the map (not on Today, Trips or Money)
      const onMap = shell.tab() === 'map';
      window.dispatchEvent(new CustomEvent('ep:start-nav', { detail: { showElevation: onMap } }));
    })
    .catch(() => undefined)
    .finally(() => { autoRouting = false; });
};
const lazyPage = (what: string, load: () => Promise<{ open(): void; close(): void }>): PageHandle => {
  let app: Promise<{ open(): void; close(): void }> | null = null;
  let wanted = false;
  return {
    show() {
      wanted = true;
      app ??= load();
      app.then((a) => { if (wanted) a.open(); }, () => { app = null; toast(`${what} could not load`, { type: 'error' }); });
    },
    hide() {
      wanted = false;
      void app?.then((a) => a.close(), () => undefined);
    },
  };
};
// Opened from the bot's 🌐 Open Finance button in Telegram (?finance=1, with Telegram's signed login after "#"):
// keep the login on this device and clean the address bar; the shell opens Money (where the loads are).
const telegramLogin = /[?&]finance=1\b/.test(location.search) || location.hash.includes('tgWebAppData=');
if (telegramLogin) {
  void import('./loads/auth').then((a) => {
    const auth = a.fromLocation(location.hash);
    if (auth) a.saveAuth(auth);
    history.replaceState(null, '', location.pathname);
  });
}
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
  reroute: () => routing.reroute(),
});
const profilePanel = mountProfilePanel(uiRoot, {
  store,
  sync,
  retry: () => store.set({ routes: [...store.get().routes] }),
  cancel: () => profileCtl.cancel(),
});
const ahead = createAheadPanel(store, { rerouteNow: () => autoReroute.now() });
const strip = createStatsStrip(store, ahead);
// the Map page's four panels (Route · Elevation · Tolls · Live): built once, shown by `store.mapMode`
const menu = createMapMenu(store);
const modeBox = createModeBox(store, {
  route: [createRouteSummary(store, tolls)],
  elevation: [profilePanel.parts.tiles, profilePanel.parts.steepDetails],
  tolls: [createTollPanel(store, tolls)],
  live: [createLiveControls(store, live), ahead.cards],
});
const banner = createLiveLoadBanner({ store, loads: savedLoads, showLoads: () => shell.go('money') });
const layout = mountLayout({ uiRoot, routePanel, profile: profilePanel, strip, store, menu, modeBox, banner, getMap: () => mapRef });
startPersistence(store);
// First open or reload during a live load: route it (replacing the restored last route) and start live navigation.
// Started before the shell so the Map page's own auto-route (onMapShown) does not run a second time.
autoLiveRoute(true);
// an address from before the regrouping (`?tab=elevation`) opens the Map on its Elevation view
if (opensElevation(location.href)) store.set({ mapMode: 'elevation' });
const shell = mountShell({
  app: qs('#app'),
  pages: {
    today: lazyPage('Today', () => Promise.all([import('./today/page'), ensureFuel(), loadsSvc()]).then(([m, fuel, svc]) => m.mountTodayPage(qs('#app'), {
      store, loads: () => svc.ready(), fuel, showMoney: () => shell.go('money'), showMap: () => shell.go('map'), showSettings: () => shell.go('settings'),
      openLoad: (id) => { shell.go('money'); void moneyPage().then((p) => p.showLoad(id)); },
      fuelNow: async () => (await ensureTruck()).now,
    }))),
    trips: lazyPage('Trips', ensureTruck),
    money: lazyPage('Money', moneyPage),
    map: { show: () => mapRef?.resize(), hide: () => undefined },
    settings: lazyPage('Settings', () => import('./settings-page/page').then((m) => m.mountSettingsPage(qs('#app'), { showMoney: () => shell.go('money') }))),
  },
  onMapShown: () => { requestAnimationFrame(() => mapRef?.resize()); autoLiveRoute(); },
  // a phone showing the graph over the map: the Map item brings the map back
  onReselect: (t) => { if (t === 'map' && isCompact() && store.get().mapMode === 'elevation') store.set({ mapMode: store.get().liveMode !== 'off' ? 'live' : 'route' }); },
});
window.addEventListener('ep:go', (e) => {
  const t = (e as CustomEvent<unknown>).detail;
  const tab = typeof t === 'string' ? resolveTab(t) : null;
  if (tab) shell.go(tab);
});
// The planner's Start button on a phone: driving shows the elevation graph, full screen over the map.
window.addEventListener('ep:start-nav', (e) => {
  const d = (e as CustomEvent<unknown>).detail;
  const show = !(typeof d === 'object' && d !== null && 'showElevation' in d && d.showElevation === false);
  if (show && isCompact() && store.get().profile) { store.set({ mapMode: 'elevation' }); shell.go('map'); }
});
// Fuel estimates are calculated in the background whatever page is showing: fetch the loads once, after the page has
// settled, when the app did not open on Money or Today (which fetch them themselves).
if (tabFromUrl(location.href) !== 'money' && tabFromUrl(location.href) !== 'today') window.setTimeout(() => { void savedLoads().catch(() => undefined); }, 3000);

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
let handle: ReturnType<typeof createMap> | null = null;
try {
  handle = createMap(qs('#map'), store, showBasemap);
} catch (err) {
  console.error(err);
  toast('The map could not start on this device — planning and elevation still work', { type: 'error' });
}

if (handle) {
  const { map } = handle;
  mapRef = map;
  window.__map = map;
  void handle.loaded.then(() => {
    map.addControl(new ImmersiveControl(store), 'top-right'); // above the terrain buttons: Exit stays at the top
    map.addControl(new TerrainControl(store), 'top-right');
    map.addControl(new GradeSignControl(store), 'top-right'); // under the map's buttons: clear of the side panel on iPad and the sheet on phones
    mountLegend(map, store, uiRoot);
    mountInspectPopup(map);
    mountMarkers(map, store);
    mountRouteLayer(map, store); // draws the latest routes once, then follows the store
    mountTollLayer(map, store, tolls);
    mountTripTrackLayer(map); // a recorded day (Trips → Recorded → Show on map)
    syncRef = mountProfileSync(map, store);
    mountLiveLayer(map, store, uiRoot);
    layout.mapReady();
    document.documentElement.dataset.mapReady = '1'; // map interactions are wired (tests wait on this)
    // optional extras (3D terrain, contours) wait until the route is drawn / the map has settled
    let extras = false;
    const startExtras = () => {
      if (extras) return;
      extras = true;
      allowTerrain3d(map, store.get().terrain);
      try {
        mountContours(map, store);
      } catch (err) {
        console.warn('Contours unavailable', err);
      }
    };
    const maybeExtras = () => {
      if (extras || store.get().routeStatus === 'loading') return;
      window.setTimeout(startExtras, DEFERRED_EXTRAS_MS);
    };
    map.once('idle', () => {
      maybeExtras();
      store.subscribe(['routeStatus'], maybeExtras);
    });
  });
}
