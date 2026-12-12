import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { BASEMAP_STYLE_URL, MAP_MAX_PITCH, IDOT_RESTRICTIONS_TILES, STYLE_TIMEOUT_MS, US_BOUNDS } from '../config';
import type { Store } from '../state/store';
import { toast } from '../ui/toast';
import { fetchJson } from '../util/http';
import { applyBasemapMode, effectiveBasemap } from './basemapMode';
import { lookPaintStale } from './lookPaint';
import { addTerrainLayers } from './layers';
import { applyPalette, currentTheme, mergeStyle, paletteStyle, startupStyle } from './style';

// Vite does not auto-resolve MapLibre's worker in production builds; point it at the bundled asset.
maplibregl.setWorkerUrl(workerUrl);

export type BasemapState = 'loading' | 'ready' | 'failed';

export interface MapHandle {
  map: maplibregl.Map;
  /** Resolves once the start-up style has loaded and the app's terrain layers exist (basemap may still be loading). */
  loaded: Promise<void>;
  basemap(): BasemapState;
  /** Fetch the basemap style again (after a failure) and swap it in without touching the camera or app layers. */
  retryBasemap(): void;
}

/**
 * The map is created straight away with a minimal style, so the app's terrain shading and route can render
 * while the basemap style is still on its way. The basemap is swapped in with `mergeStyle` when it arrives.
 */
export function createMap(
  container: HTMLElement,
  store: Store,
  onBasemap: (s: BasemapState) => void,
  /** The basemap style, already on its way (src/map/warmup.ts): used by the first attempt instead of fetching again. */
  firstStyle?: Promise<StyleSpecification>,
): MapHandle {
  const map = new maplibregl.Map({
    container,
    style: startupStyle(currentTheme()),
    bounds: US_BOUNDS,
    fitBoundsOptions: { padding: 20 },
    maxPitch: MAP_MAX_PITCH,
    attributionControl: false,
    pixelRatio: Math.min(window.devicePixelRatio, 2),
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'top-right');
  map.addControl(
    new maplibregl.FullscreenControl({ container: document.getElementById('app') ?? container.parentElement ?? container }),
    'top-right',
  );
  const resizeDashboard = () =>
    requestAnimationFrame(() => {
      map.resize();
      window.dispatchEvent(new Event('ep:layout'));
    });
  document.addEventListener('fullscreenchange', resizeDashboard);
  document.addEventListener('webkitfullscreenchange', resizeDashboard);
  const scale = new maplibregl.ScaleControl({ unit: store.get().units });
  map.addControl(scale, 'bottom-left');
  store.subscribe(['units'], (s) => scale.setUnit(s.units));
  const attribution = (provider: 'valhalla' | 'ors-hgv') =>
    `Search: <a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon by komoot</a> · Routing: ${
      provider === 'ors-hgv'
        ? '<a href="https://openrouteservice.org" target="_blank" rel="noopener">OpenRouteService</a>'
        : '<a href="https://valhalla.openstreetmap.de" target="_blank" rel="noopener">Valhalla / FOSSGIS</a>'
    } · Basemap: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>`;
  let attrCtl = new maplibregl.AttributionControl({ compact: true, customAttribution: attribution(store.get().routingProvider) });
  map.addControl(attrCtl, 'bottom-right');
  const foldAttribution = () =>
    map.getContainer().querySelector('.maplibregl-ctrl-attrib.maplibregl-compact')?.classList.remove('maplibregl-compact-show');
  map.once('load', foldAttribution);
  store.subscribe(['routingProvider'], (s) => {
    map.removeControl(attrCtl);
    attrCtl = new maplibregl.AttributionControl({ compact: true, customAttribution: attribution(s.routingProvider) });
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

  const loaded = new Promise<void>((resolve) => {
    map.once('load', () => {
      addTerrainLayers(map, store.get().terrain, effectiveBasemap(store.get()), store.get().immersive);
      map.addSource('idot-restrictions', {
        type: 'raster',
        tiles: [IDOT_RESTRICTIONS_TILES],
        tileSize: 256,
        bounds: [-91.52, 36.96, -87.49, 42.52],
        attribution:
          '<a href="https://www.gettingaroundillinois.com/" target="_blank" rel="noopener">Illinois DOT restrictions</a>',
      });
      map.addLayer({ id: 'idot-restrictions', type: 'raster', source: 'idot-restrictions', minzoom: 10 });
      resolve();
    });
  });

  let state: BasemapState = 'loading';
  const setState = (s: BasemapState) => {
    state = s;
    onBasemap(s);
  };
  let attempt = 0;
  const loadBasemap = async () => {
    const mine = ++attempt;
    setState('loading');
    let style: StyleSpecification;
    try {
      style = await (mine === 1 && firstStyle
        ? firstStyle
        : fetchJson<StyleSpecification>(BASEMAP_STYLE_URL, { timeoutMs: STYLE_TIMEOUT_MS, retries: 0 }));
    } catch (err) {
      if (mine !== attempt) return;
      console.warn('Basemap style failed', err);
      setState('failed');
      return;
    }
    await loaded;
    if (mine !== attempt) return;
    map.setStyle(paletteStyle(style, currentTheme()), { transformStyle: (prev, next) => mergeStyle(prev, next) });
    map.once('style.load', () => {
      // the new basemap's layers arrive visible: hide what the current look hides
      applyBasemapMode(map, effectiveBasemap(store.get()), store.get().terrain, store.get().immersive);
      setState('ready');
    });
  };
  void loadBasemap();
  // the theme re-paints the shading in its colours; the look then paints its own again
  const repaint = () => {
    applyPalette(map, currentTheme());
    lookPaintStale(map);
    applyBasemapMode(map, effectiveBasemap(store.get()), store.get().terrain, store.get().immersive);
  };
  window.addEventListener('ep:theme', () => {
    if (!map.isStyleLoaded()) {
      map.once('idle', repaint);
      return;
    }
    repaint();
  });

  return { map, loaded, basemap: () => state, retryBasemap: () => void loadBasemap() };
}
