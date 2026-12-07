import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/theme.css';
import { sampleElevation } from './elevation/sampler';
import { createMap } from './map/createMap';
import { mountInspectPopup } from './map/inspectPopup';
import { mountLegend } from './map/legend';
import { TerrainControl } from './map/terrainControls';
import { mountMarkers } from './map/markers';
import { mountRouteLayer } from './map/routeLayer';
import { startLiveController } from './live/controller';
import { mountLiveLayer } from './map/liveLayer';
import { createAheadPanel } from './ui/aheadPanel';
import { createLiveControls } from './ui/liveControls';
import { startProfileController } from './profile/controller';
import { startRoutingController } from './routing/controller';
import { mountProfileSync } from './map/profileSync';
import { mountLayout } from './ui/layout';
import { mountProfilePanel } from './ui/profilePanel';
import { mountRoutePanel } from './ui/routePanel';
import { registerServiceWorker } from './pwa';
import { startPersistence } from './state/persist';
import { createStore, defaultState, loadSettings, saveSettings } from './state/store';
import { qs } from './ui/dom';
import { toast } from './ui/toast';

declare global {
  interface Window {
    __store?: ReturnType<typeof createStore>;
    __map?: import('maplibre-gl').Map;
    __sample?: typeof sampleElevation;
    __live?: import('./live/controller').LiveController;
  }
}

const store = createStore({ ...defaultState(), ...loadSettings() });
store.subscribe(
  [
    'units',
    'routingProvider',
    'orsApiKey',
    'terrain',
    'lookaheadMeters',
    'alertsEnabled',
    'smoothing',
    'vehicle',
  ],
  (s) => saveSettings(s),
);
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  window.__store = store;
  window.__sample = sampleElevation;
}

registerServiceWorker();

createMap(qs('#map'), store)
  .then((map) => {
    window.__map = map;
    map.addControl(new TerrainControl(store), 'top-right');
    mountLegend(map, store, qs('#ui-root'));
    mountInspectPopup(map);
    mountMarkers(map, store);
    mountRouteLayer(map, store);
    const controller = startRoutingController(store);
    const profileCtl = startProfileController(store);
    const sync = mountProfileSync(map, store);
    let settings: Promise<{ open(): void }> | null = null;
    const openSettings = () => {
      settings ??= import('./ui/settingsDialog').then((m) => m.createSettingsDialog(store));
      void settings.then((d) => d.open());
    };
    const routePanel = mountRoutePanel(qs('#ui-root'), {
      store,
      map,
      openSettings,
      reroute: () => controller.reroute(),
    });
    mountLiveLayer(map, store, qs('#ui-root'));
    const live = startLiveController(store);
    window.__live = live;
    const profilePanel = mountProfilePanel(qs('#ui-root'), {
      liveControls: createLiveControls(store, live),
      ahead: createAheadPanel(store),
      store,
      sync,
      retry: () => store.set({ routes: [...store.get().routes] }),
      cancel: () => profileCtl.cancel(),
    });
    mountLayout(qs('#ui-root'), routePanel, profilePanel, map, store);
    startPersistence(store);
  })
  .catch((err: unknown) => {
    console.error(err);
    toast('Failed to start the map', { type: 'error' });
  });
