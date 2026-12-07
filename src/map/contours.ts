import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap, VectorTileSource } from 'maplibre-gl';
import mlcontour from 'maplibre-contour';
import { CONTOUR_MIN_ZOOM, CONTOUR_THRESHOLDS_FT, CONTOUR_THRESHOLDS_M, TERRARIUM_URL } from '../config';
import type { Store } from '../state/store';
import { findInsertBeforeId } from './layers';

const SOURCE = 'contours';
const FT_PER_M = 3.28084;

let demSource: InstanceType<typeof mlcontour.DemSource> | null = null;

function getDemSource(): InstanceType<typeof mlcontour.DemSource> {
  if (!demSource) {
    demSource = new mlcontour.DemSource({
      url: TERRARIUM_URL,
      encoding: 'terrarium',
      maxzoom: 15,
      worker: true,
    });
    demSource.setupMaplibre(maplibregl);
  }
  return demSource;
}

function tileUrl(units: 'imperial' | 'metric'): string {
  const imperial = units === 'imperial';
  return getDemSource().contourProtocolUrl({
    multiplier: imperial ? FT_PER_M : 1,
    thresholds: imperial ? CONTOUR_THRESHOLDS_FT : CONTOUR_THRESHOLDS_M,
    elevationKey: 'ele',
    levelKey: 'level',
    contourLayer: 'contours',
    overzoom: 1,
  });
}

/** Topographic contour lines generated client-side from the DEM; they appear and densify as you zoom in. */
export function mountContours(map: MlMap, store: Store): void {
  const unitSuffix = () => (store.get().units === 'imperial' ? ' ft' : ' m');
  map.addSource(SOURCE, {
    type: 'vector',
    tiles: [tileUrl(store.get().units)],
    maxzoom: 15,
  });
  const before = findInsertBeforeId(map);
  map.addLayer(
    {
      id: 'contour-lines',
      type: 'line',
      source: SOURCE,
      'source-layer': 'contours',
      minzoom: CONTOUR_MIN_ZOOM,
      paint: {
        'line-color': 'rgba(70, 50, 30, 0.55)',
        'line-width': ['match', ['get', 'level'], 1, 1.1, 0.5],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], CONTOUR_MIN_ZOOM, 0, CONTOUR_MIN_ZOOM + 1, 1],
      },
    },
    before,
  );
  map.addLayer({
    id: 'contour-labels',
    type: 'symbol',
    source: SOURCE,
    'source-layer': 'contours',
    minzoom: CONTOUR_MIN_ZOOM + 1,
    filter: ['>', ['get', 'level'], 0],
    layout: {
      'symbol-placement': 'line',
      'text-size': 10,
      'text-field': ['concat', ['number-format', ['get', 'ele'], {}], unitSuffix()],
      'text-font': ['Noto Sans Regular'],
    },
    paint: {
      'text-color': '#5a4632',
      'text-halo-color': 'rgba(255,255,255,0.85)',
      'text-halo-width': 1.2,
    },
  });
  store.subscribe(['units'], (s) => {
    (map.getSource(SOURCE) as VectorTileSource | undefined)?.setTiles([tileUrl(s.units)]);
    map.setLayoutProperty('contour-labels', 'text-field', [
      'concat',
      ['number-format', ['get', 'ele'], {}],
      unitSuffix(),
    ]);
  });
}
