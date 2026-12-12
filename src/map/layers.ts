import type {
  Map as MlMap,
  SourceSpecification,
} from 'maplibre-gl';
import { TERRARIUM_URL } from '../config';
import type { AppState, Basemap } from '../state/store';
import { addImageryLayers, applyBasemapMode } from './basemapMode';
import { colorReliefExpression } from './colorRamp';
import { hillshadeStrength, tintOpacity } from './lookPaint';
import { currentTheme, PALETTES } from './style';

type TerrainSettings = AppState['terrain'];

const DEM_ATTRIBUTION = 'Terrain: Mapzen/AWS Terrain Tiles (USGS 3DEP, SRTM, GMTED, ETOPO1)';

function demSource(): SourceSpecification {
  return {
    type: 'raster-dem',
    tiles: [TERRARIUM_URL],
    tileSize: 256,
    maxzoom: 15,
    encoding: 'terrarium',
    attribution: DEM_ATTRIBUTION,
  };
}

export const DEM_SOURCES = ['dem-terrain', 'dem-hillshade', 'dem-relief'] as const;

export function addDemSources(map: MlMap): void {
  for (const id of DEM_SOURCES) if (!map.getSource(id)) map.addSource(id, demSource());
}

export function findInsertBeforeId(map: MlMap): string | undefined {
  const layers = map.getStyle().layers ?? [];
  const road = layers.find((l) => /^(road|highway|transportation|tunnel|bridge)/.test(l.id));
  if (road) return road.id;
  return layers.find((l) => l.type === 'symbol')?.id;
}

export function addTerrainLayers(map: MlMap, t: TerrainSettings, mode: Basemap = t.basemap, clean = false): void {
  addDemSources(map);
  const before = findInsertBeforeId(map);
  if (!map.getLayer('elevation-tint')) {
    map.addLayer(
      {
        id: 'elevation-tint',
        type: 'color-relief',
        source: 'dem-relief',
        paint: {
          'color-relief-color': colorReliefExpression(),
          'color-relief-opacity': tintOpacity(t.tintOpacity),
        },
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
  addImageryLayers(map); // under the tint and shading
  applyTerrainSettings(map, t, mode, clean);
}

/**
 * 3D terrain is an optional extra: it waits until the selected route has been drawn (or the map has idled) so
 * the first visible route is not delayed by terrain mesh tiles. Exaggeration only changes rendering.
 */
let terrain3dAllowed = false;
export function allowTerrain3d(map: MlMap, t: TerrainSettings, mode: Basemap = t.basemap, clean = false): void {
  terrain3dAllowed = true;
  applyTerrainSettings(map, t, mode, clean);
}

/** `mode` is the look on screen (src/map/basemapMode.ts `effectiveBasemap`) and `clean` the immersive view's
 * uncluttered version of it; they decide which layers show. */
export function applyTerrainSettings(map: MlMap, t: TerrainSettings, mode: Basemap = t.basemap, clean = false): void {
  applyBasemapMode(map, mode, t, clean); // which layers show, and the look's shading and tint
  if (t.enabled3d && terrain3dAllowed) {
    map.setTerrain({ source: 'dem-terrain', exaggeration: t.exaggeration });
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
  } else {
    map.setTerrain(null);
  }
}
