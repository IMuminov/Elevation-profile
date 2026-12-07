import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { BASEMAP_STYLE_URL, US_BOUNDS } from '../config';
import type { Store } from '../state/store';
import { toast } from '../ui/toast';
import { fetchJson } from '../util/http';
import { mountContours } from './contours';
import { addTerrainLayers } from './layers';

export function fallbackStyle(): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {},
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe6e9' } }],
  };
}

// Vite does not auto-resolve MapLibre's worker in production builds; point it at the bundled asset.
maplibregl.setWorkerUrl(workerUrl);

async function loadStyle(): Promise<StyleSpecification> {
  try {
    return await fetchJson<StyleSpecification>(BASEMAP_STYLE_URL, { timeoutMs: 8000 });
  } catch (err) {
    console.warn('Basemap style failed', err);
    toast('Basemap unavailable — showing terrain only', { type: 'error' });
    return fallbackStyle();
  }
}

export async function createMap(container: HTMLElement, store: Store): Promise<maplibregl.Map> {
  const style = await loadStyle();
  const map = new maplibregl.Map({
    container,
    style,
    bounds: US_BOUNDS,
    fitBoundsOptions: { padding: 20 },
    maxPitch: 85,
    attributionControl: false,
    pixelRatio: Math.min(window.devicePixelRatio, 2),
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'top-right');
  map.addControl(new maplibregl.FullscreenControl({ container: document.getElementById('app') ?? container.parentElement ?? container }), 'top-right');
  // Fullscreen the entire dashboard, not just the map canvas.
  const resizeDashboard = () => requestAnimationFrame(() => {
    map.resize();
    window.dispatchEvent(new Event('ep:layout'));
  });
  document.addEventListener('fullscreenchange', resizeDashboard);
  document.addEventListener('webkitfullscreenchange', resizeDashboard);
  const scale = new maplibregl.ScaleControl({ unit: store.get().units });
  map.addControl(scale, 'bottom-left');
  store.subscribe(['units'], (s) => scale.setUnit(s.units));
  const attribution = (provider: 'osrm' | 'ors-hgv') =>
    `Search: <a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon by komoot</a> · Routing: ${
      provider === 'ors-hgv'
        ? '<a href="https://openrouteservice.org" target="_blank" rel="noopener">OpenRouteService</a>'
        : '<a href="https://project-osrm.org" target="_blank" rel="noopener">OSRM</a>'
    }`;
  let attrCtl = new maplibregl.AttributionControl({
    compact: true,
    customAttribution: attribution(store.get().routingProvider),
  });
  map.addControl(attrCtl, 'bottom-right');
  // start with the attribution folded into its (i) button so it never covers the legend
  const foldAttribution = () =>
    map
      .getContainer()
      .querySelector('.maplibregl-ctrl-attrib.maplibregl-compact')
      ?.classList.remove('maplibregl-compact-show');
  map.once('load', foldAttribution);
  store.subscribe(['routingProvider'], (s) => {
    map.removeControl(attrCtl);
    attrCtl = new maplibregl.AttributionControl({
      compact: true,
      customAttribution: attribution(s.routingProvider),
    });
    map.addControl(attrCtl, 'bottom-right');
    foldAttribution();
  });

  let terrainErrorShown = false;
  map.on('error', (e) => {
    console.warn('map error', e.error);
    const msg = String((e as { error?: { message?: string } }).error?.message ?? '');
    const sourceId = (e as { sourceId?: string }).sourceId ?? '';
    if (!terrainErrorShown && (sourceId.startsWith('dem-') || /terrarium|elevation-tiles/.test(msg))) {
      terrainErrorShown = true;
      toast('Terrain tiles failed to load', { type: 'error' });
    }
  });

  await new Promise<void>((resolve) => {
    if (map.loaded() && map.isStyleLoaded()) resolve();
    else map.once('load', () => resolve());
  });
  addTerrainLayers(map, store.get().terrain);
  try {
    mountContours(map, store);
  } catch (err) {
    console.warn('Contours unavailable', err);
  }
  return map;
}
