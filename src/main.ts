import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/theme.css';
import { applyTheme } from './util/theme';
import './styles/workspace.css';
import './styles/tolls.css';
import { DEFERRED_EXTRAS_MS } from './config';
import { sampleElevation } from './elevation/sampler';
import { startLiveController } from './live/controller';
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
import { TerrainControl } from './map/terrainControls';
import { startProfileController } from './profile/controller';
import { registerServiceWorker } from './pwa';
import { startRoutingController } from './routing/controller';
import { startPersistence } from './state/persist';
import { createStore, defaultState, loadSettings, saveSettings } from './state/store';
import { createAheadPanel } from './ui/aheadPanel';
import { h, qs } from './ui/dom';
import { mountLayout } from './ui/layout';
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

const store = createStore({ ...defaultState(), ...loadSettings() });
store.subscribe(
  ['units', 'routingProvider', 'orsApiKey', 'terrain', 'lookaheadMeters', 'alertsEnabled', 'smoothing', 'vehicle'],
  (s) => saveSettings(s),
);
const debug = import.meta.env.DEV || new URLSearchParams(location.search).has('debug');
if (debug) {
  window.__store = store;
  window.__sample = sampleElevation;
}

registerServiceWorker();

// ---- 1. planning and driving logic: independent of the map ----------------------------------------------
const uiRoot = qs('#ui-root');
const tolls = createTollStore();
const routing = startRoutingController(store, { onAvoid: (avoid) => tolls.set({ avoid }) });
startTollController(store, tolls); // tariffs load lazily, only for the area of a route
const profileCtl = startProfileController(store);
const live = startLiveController(store);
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

// The Truck page is a separate chunk, loaded on first use; the map UI underneath keeps running while it is open.
let truckApp: Promise<import('./truck/ui/mount').TruckApp> | null = null;
const openTruck = () => {
  truckApp ??= import('./truck/ui/mount').then((m) => m.mountTruck(qs('#app'), store, () => {}));
  void truckApp.then((t) => t.open()).catch(() => toast('The truck page could not load', { type: 'error' }));
};
const ensureTruck = () => {
  truckApp ??= import('./truck/ui/mount').then((m) => m.mountTruck(qs('#app'), store, () => {}));
  return truckApp;
};
// Finance: its own lazy chunk; same store, so the map and active route are untouched. On the owner hostname it opens the
// Finance API page; on GitHub Pages it shows the loads saved by the Telegram load-board bot (src/loads).
let financeApp: Promise<{ open(): void }> | null = null;
const openFinance = () => {
  void import('./finance/entry')
    .then(async (e) => {
      const mode = await e.resolveFinanceEntry();
      financeApp ??= mode === 'live'
        ? import('./finance/mount').then((m) => m.mountFinance(qs('#app'), store, ensureTruck))
        : import('./loads/mount').then((m) => m.mountLoads(qs('#app')));
      (await financeApp).open();
    })
    .catch(() => toast('Finance could not load', { type: 'error' }));
};
// Opened from the bot's 🌐 Open Finance button in Telegram (?finance=1, with Telegram's signed login after "#"):
// keep the login on this device, clean the address bar, open Finance.
if (/[?&]finance=1\b/.test(location.search) || location.hash.includes('tgWebAppData=')) {
  void import('./loads/auth').then((a) => {
    const auth = a.fromLocation(location.hash);
    if (auth) a.saveAuth(auth);
    history.replaceState(null, '', location.pathname);
    openFinance();
  });
}
// The site opens on the loads list, before the map: no probe, no waiting. "Map" in its top bar goes to the map; `?map` or a
// shared route link (`r=`) starts on the map.
if (!/[?&]finance=1\b/.test(location.search) && !location.hash.includes('tgWebAppData=')
    && !/[?&](map|r)(=|&|$)/.test(location.search)) {
  void import('./loads/mount').then((m) => m.mountLoads(qs('#app')).open()).catch(() => toast('Loads could not load', { type: 'error' }));
}
try {
  // a trip that was being tracked when the app closed keeps tracking: start the estimator in the background
  if (localStorage.getItem('ep:truck:v1')?.includes('"tracking":true')) {
    truckApp = import('./truck/ui/mount').then((m) => m.mountTruck(qs('#app'), store, () => {}));
  }
} catch {
  /* storage unavailable */
}

const routePanel = mountRoutePanel(uiRoot, {
  store,
  getMap: () => mapRef,
  openSettings,
  openTruck,
  openFinance,
  reroute: () => routing.reroute(),
  extra: createTollPanel(store, tolls),
});
const profilePanel = mountProfilePanel(uiRoot, {
  liveControls: createLiveControls(store, live),
  store,
  sync,
  retry: () => store.set({ routes: [...store.get().routes] }),
  cancel: () => profileCtl.cancel(),
  openTruck,
  openFinance,
});
const strip = createStatsStrip(store, createAheadPanel(store), profilePanel);
const layout = mountLayout({ uiRoot, routePanel, profile: profilePanel, strip, store, getMap: () => mapRef });
startPersistence(store);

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
    map.addControl(new TerrainControl(store), 'top-right');
    mountLegend(map, store, uiRoot);
    mountInspectPopup(map);
    mountMarkers(map, store);
    mountRouteLayer(map, store); // draws the latest routes once, then follows the store
    mountTollLayer(map, store, tolls);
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
