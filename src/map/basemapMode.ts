// The map's look: Map (the vector basemap with the app's tint, hillshade and contours), three relief looks that shade
// the same map differently (Shaded, Swiss, Atlas: src/map/lookPaint.ts), Satellite (USGS aerial photos
// draped over the terrain, with the basemap's roads and labels on top) or Topo (the USGS topo map, which has its own
// roads, names and contours). Chosen in the terrain options; the immersive view keeps its own choice (satellite) and
// shows it clean: no basemap roads, road names or shop pins over the photos, only place, water and peak names.
import type { Map as MlMap } from 'maplibre-gl';
import { RASTER_BASEMAPS } from '../config';
import type { AppState, Basemap } from '../state/store';
import { applyLookPaint, isReliefLook } from './lookPaint';
import { isOwnLayer } from './style';

export const IMAGERY_LAYERS = { satellite: 'imagery-satellite', topo: 'imagery-topo' } as const;

/** The look on screen now: the immersive view has its own. */
export function effectiveBasemap(s: Pick<AppState, 'immersive' | 'terrain'>): Basemap {
  return s.immersive ? s.terrain.immersiveBasemap : s.terrain.basemap;
}

export interface LayerKind {
  id: string;
  type: string;
  'source-layer'?: string;
}

/** Atlas colours the land by height: the basemap's park and land-use colours go. */
const LAND_FILLS = new Set(['park', 'landuse', 'landcover']);

/** Basemap label groups the clean (immersive) Satellite look keeps: towns, water and peaks. */
const CLEAN_LABELS = new Set(['place', 'water_name', 'mountain_peak']);

/**
 * Which layers show for a look (pure). Own layers: the imagery of the look; elevation tint only on Map; hillshade
 * (if switched on) on Map and Topo, not on photos, which have real shadows; the app's contours only on Map (dense lines
 * stripe the photos, and Topo has its own). Basemap layers: all on Map; on Satellite the area fills go (photos show
 * the ground) and lines and labels stay; on Topo all go (the topo map draws its own). `clean` (the immersive view):
 * Satellite also drops the basemap's lines (white streets, rails, borders) and every label but place, water and peak
 * names. Relief looks (Shaded, Swiss, Atlas): the map with its shading always on and no contours; Atlas adds its
 * height colours in place of the land-use fills. Route, tolls, live position stay. null: not this module's to decide.
 */
export function layerVisible(l: LayerKind, mode: Basemap, hillshade: boolean, clean = false): boolean | null {
  if (l.id === IMAGERY_LAYERS.satellite) return mode === 'satellite';
  if (l.id === IMAGERY_LAYERS.topo) return mode === 'topo';
  if (l.id === 'elevation-tint') return mode === 'map' || mode === 'atlas';
  if (l.id === 'hillshade') return isReliefLook(mode) || (hillshade && mode !== 'satellite');
  if (l.id === 'contour-lines' || l.id === 'contour-labels') return mode === 'map';
  if (l.id === 'idot-restrictions') return null; // its own switch in the terrain options
  if (isOwnLayer(l.id)) return true;
  if (mode === 'map' || mode === 'shaded' || mode === 'swiss') return true;
  if (mode === 'atlas') return !(l.type === 'fill' && LAND_FILLS.has(l['source-layer'] ?? ''));
  if (mode === 'topo') return false;
  if (l.type === 'fill' || l.type === 'fill-extrusion' || l.type === 'raster' || l.type === 'background') return false;
  if (!clean) return true;
  return l.type === 'symbol' && CLEAN_LABELS.has(l['source-layer'] ?? '');
}

/** Adds the two imagery sources and layers once (hidden), right under the app's terrain shading. */
export function addImageryLayers(map: MlMap): void {
  for (const mode of ['satellite', 'topo'] as const) {
    const id = IMAGERY_LAYERS[mode];
    if (!map.getSource(id)) {
      map.addSource(id, {
        type: 'raster',
        tiles: [RASTER_BASEMAPS[mode].tiles],
        tileSize: 256,
        maxzoom: RASTER_BASEMAPS.maxzoom,
        attribution: RASTER_BASEMAPS[mode].attribution,
      });
    }
    if (!map.getLayer(id)) {
      const paint = mode === 'satellite' ? { 'raster-saturation': 0.1, 'raster-contrast': 0.08 } : {};
      map.addLayer({ id, type: 'raster', source: id, layout: { visibility: 'none' }, paint }, map.getLayer('elevation-tint') ? 'elevation-tint' : undefined);
    }
  }
}

/** Shows and hides layers for the look and paints its shading and tint. Cheap to call again (after a basemap swap,
 * contours arriving, a setting, the theme). */
export function applyBasemapMode(map: MlMap, mode: Basemap, t: Pick<AppState['terrain'], 'hillshade' | 'tintOpacity'>, clean = false): void {
  applyLookPaint(map, mode, t.tintOpacity);
  for (const l of map.getStyle()?.layers ?? []) {
    const show = layerVisible(l, mode, t.hillshade, clean);
    if (show === null) continue;
    const want = show ? 'visible' : 'none';
    if ((map.getLayoutProperty(l.id, 'visibility') ?? 'visible') !== want) map.setLayoutProperty(l.id, 'visibility', want);
  }
}
