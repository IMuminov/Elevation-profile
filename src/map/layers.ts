import type { ExpressionSpecification, Map as MlMap, SourceSpecification } from 'maplibre-gl';
import { HILLSHADE_ZOOM_STOPS, MAP_LOOK, TERRARIUM_URL, TINT_ZOOM_FADE } from '../config';
import type { AppState } from '../state/store';
import { addImageryLayer, applyBasemapMode } from './basemapMode';
import { colorReliefExpression } from './colorRamp';
import { currentTheme, PALETTES } from './style';

type TerrainSettings = AppState['terrain'];

const DEM_ATTRIBUTION = 'Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED, ETOPO1)';

function demSource(): SourceSpecification {
  return { type: 'raster-dem', tiles: [TERRARIUM_URL], tileSize: 256, maxzoom: 15, encoding: 'terrarium', attribution: DEM_ATTRIBUTION };
}

/** The shading and the height colours (always). The 3D source is added the first time 3D is switched on. */
export const DEM_SOURCES = ['dem-hillshade', 'dem-relief'] as const;
export const DEM_3D = 'dem-terrain';

/** Relief shading grows stronger as you zoom in, so small ridges and gullies stand out. */
export function hillshadeStrength(): ExpressionSpecification {
  const stops = HILLSHADE_ZOOM_STOPS.flatMap(([z, e]) => [z, e]);
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

/** Tint opacity that fades toward high zoom so basemap detail (streets, trails) shows through. */
export function tintOpacity(base: number): ExpressionSpecification {
  const stops = TINT_ZOOM_FADE.flatMap(([z, f]) => [z, base * f]);
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

export function findInsertBeforeId(map: MlMap): string | undefined {
  const layers = map.getStyle().layers ?? [];
  const road = layers.find((l) => /^(road|highway|transportation|tunnel|bridge)/.test(l.id));
  if (road) return road.id;
  return layers.find((l) => l.type === 'symbol')?.id;
}

export function addTerrainLayers(map: MlMap, t: TerrainSettings): void {
  for (const id of DEM_SOURCES) if (!map.getSource(id)) map.addSource(id, demSource());
  const before = findInsertBeforeId(map);
  if (!map.getLayer('elevation-tint')) {
    map.addLayer(
      {
        id: 'elevation-tint',
        type: 'color-relief',
        source: 'dem-relief',
        paint: { 'color-relief-color': colorReliefExpression(), 'color-relief-opacity': tintOpacity(MAP_LOOK.tintOpacity) },
      },
      before,
    );
  }
  if (!map.getLayer('hillshade')) {
    map.addLayer(
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'dem-hillshade',
        paint: {
          'hillshade-exaggeration': hillshadeStrength(),
          'hillshade-shadow-color': PALETTES[currentTheme()].hillshade[0],
          'hillshade-highlight-color': PALETTES[currentTheme()].hillshade[1],
          'hillshade-illumination-anchor': 'map',
        },
      },
      before,
    );
  }
  addImageryLayer(map); // under the tint and shading
  applyTerrainSettings(map, t);
}

/** Shows the look's layers and switches 3D terrain on or off. The 3D source is added on the first switch-on, so a
 * flat map never asks for its tiles. */
export function applyTerrainSettings(map: MlMap, t: TerrainSettings): void {
  applyBasemapMode(map, t.basemap);
  if (!t.enabled3d) {
    if (map.getTerrain()) map.setTerrain(null);
    return;
  }
  if (!map.getSource(DEM_3D)) map.addSource(DEM_3D, demSource());
  map.setTerrain({ source: DEM_3D, exaggeration: MAP_LOOK.exaggeration });
  if (typeof map.setSky === 'function') {
    const dark = currentTheme() === 'dark';
    map.setSky({
      'sky-color': dark ? '#0d1520' : '#88C6FC',
      'horizon-color': dark ? '#1f2a38' : '#f0f8ff',
      'fog-color': dark ? '#1f2630' : '#ffffff',
      'sky-horizon-blend': 0.5,
      'horizon-fog-blend': 0.5,
      'fog-ground-blend': 0.5,
    });
  }
}
