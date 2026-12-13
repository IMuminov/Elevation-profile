// The map's two looks: Map (the vector basemap with the app's height colours and shading) and Satellite (USGS aerial
// photos under the basemap's roads and labels). Flipped by the look button on the map (src/map/mapButtons.ts).
import type { Map as MlMap } from 'maplibre-gl';
import { RASTER_BASEMAPS } from '../config';
import type { Basemap } from '../state/store';
import { isOwnLayer } from './style';

export const SATELLITE_LAYER = 'imagery-satellite';

export interface LayerKind {
  id: string;
  type: string;
}

/**
 * Which layers show for a look (pure). Own layers: the photos only on Satellite; the height colours and the shading
 * only on Map (photos have real shadows). Basemap layers: all on Map; on Satellite the area fills go (the photos show
 * the ground), lines and labels stay. Route, tolls and the live position always show.
 */
export function layerVisible(l: LayerKind, mode: Basemap): boolean {
  if (l.id === SATELLITE_LAYER) return mode === 'satellite';
  if (l.id === 'elevation-tint' || l.id === 'hillshade') return mode === 'map';
  if (isOwnLayer(l.id) || mode === 'map') return true;
  return !(l.type === 'fill' || l.type === 'fill-extrusion' || l.type === 'raster' || l.type === 'background');
}

/** Adds the Satellite source and layer once (hidden), right under the app's terrain shading. Its tiles are only asked
 * for when the layer is shown. */
export function addImageryLayer(map: MlMap): void {
  if (!map.getSource(SATELLITE_LAYER)) {
    map.addSource(SATELLITE_LAYER, {
      type: 'raster',
      tiles: [RASTER_BASEMAPS.satellite.tiles],
      tileSize: 256,
      maxzoom: RASTER_BASEMAPS.maxzoom,
      attribution: RASTER_BASEMAPS.satellite.attribution,
    });
  }
  if (!map.getLayer(SATELLITE_LAYER)) {
    map.addLayer(
      { id: SATELLITE_LAYER, type: 'raster', source: SATELLITE_LAYER, layout: { visibility: 'none' }, paint: { 'raster-saturation': 0.1, 'raster-contrast': 0.08 } },
      map.getLayer('elevation-tint') ? 'elevation-tint' : undefined,
    );
  }
}

/** Shows and hides layers for the look. Cheap to call again (after a basemap swap, the theme). */
export function applyBasemapMode(map: MlMap, mode: Basemap): void {
  for (const l of map.getStyle()?.layers ?? []) {
    const want = layerVisible(l, mode) ? 'visible' : 'none';
    if ((map.getLayoutProperty(l.id, 'visibility') ?? 'visible') !== want) map.setLayoutProperty(l.id, 'visibility', want);
  }
}
