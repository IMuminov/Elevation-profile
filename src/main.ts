import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import { sampleElevation } from './elevation/sampler';
import { createMap } from './map/createMap';
import { mountInspectPopup } from './map/inspectPopup';
import { mountLegend } from './map/legend';
import { TerrainControl } from './map/terrainControls';
import { createStore, defaultState, loadSettings, saveSettings } from './state/store';
import { h, qs } from './ui/dom';
import { toast } from './ui/toast';

declare global {
  interface Window {
    __store?: ReturnType<typeof createStore>;
    __map?: import('maplibre-gl').Map;
    __sample?: typeof sampleElevation;
  }
}

const store = createStore({ ...defaultState(), ...loadSettings() });
store.subscribe(['units', 'routingProvider', 'orsApiKey', 'terrain', 'lookaheadMeters'], (s) =>
  saveSettings(s),
);
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  window.__store = store;
  window.__sample = sampleElevation;
}

qs('#ui-root').append(h('div', { class: 'app-badge' }, 'US Elevation Profile'));

createMap(qs('#map'), store)
  .then((map) => {
    window.__map = map;
    map.addControl(new TerrainControl(store), 'top-right');
    mountLegend(map, store, qs('#ui-root'));
    mountInspectPopup(map);
  })
  .catch((err: unknown) => {
    console.error(err);
    toast('Failed to start the map', { type: 'error' });
  });
