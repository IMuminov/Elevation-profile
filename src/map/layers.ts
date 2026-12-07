import type {
  ExpressionSpecification,
  FillLayerSpecification,
  Map as MlMap,
  SourceSpecification,
} from 'maplibre-gl';
import { HILLSHADE_ZOOM_STOPS, TERRARIUM_URL, TINT_ZOOM_FADE } from '../config';
import type { AppState } from '../state/store';
import { colorReliefExpression } from './colorRamp';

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

/** Tint opacity that fades toward high zoom so basemap detail (streets, buildings, trails) shows through. */
function tintOpacity(base: number): ExpressionSpecification {
  const stops = TINT_ZOOM_FADE.flatMap(([z, f]) => [z, base * f]);
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

/** Relief shading grows stronger as you zoom in, so small ridges and gullies stand out. */
function hillshadeStrength(): ExpressionSpecification {
  const stops = HILLSHADE_ZOOM_STOPS.flatMap(([z, e]) => [z, e]);
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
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

const DIM_RE = /landcover|landuse|park|wood|grass|forest|sand|ice|glacier/;

function dimLandLayers(map: MlMap): void {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== 'fill' || !DIM_RE.test(layer.id)) continue;
    const current = (layer as FillLayerSpecification).paint?.['fill-opacity'];
    try {
      map.setPaintProperty(
        layer.id,
        'fill-opacity',
        typeof current === 'number' ? current * 0.3 : typeof current === 'undefined' ? 0.3 : 0.15,
      );
    } catch (err) {
      console.warn('dimLandLayers', layer.id, err);
    }
  }
}

export function addTerrainLayers(map: MlMap, t: TerrainSettings): void {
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
          'hillshade-shadow-color': '#473B24',
          'hillshade-highlight-color': '#FFFFFF',
          'hillshade-illumination-anchor': 'map',
        },
      },
      before,
    );
  }
  dimLandLayers(map);
  applyTerrainSettings(map, t);
}

export function applyTerrainSettings(map: MlMap, t: TerrainSettings): void {
  if (map.getLayer('elevation-tint'))
    map.setPaintProperty('elevation-tint', 'color-relief-opacity', tintOpacity(t.tintOpacity));
  if (map.getLayer('hillshade'))
    map.setLayoutProperty('hillshade', 'visibility', t.hillshade ? 'visible' : 'none');
  if (t.enabled3d) {
    map.setTerrain({ source: 'dem-terrain', exaggeration: t.exaggeration });
    if (typeof map.setSky === 'function') {
      map.setSky({
        'sky-color': '#88C6FC',
        'horizon-color': '#f0f8ff',
        'fog-color': '#ffffff',
        'sky-horizon-blend': 0.5,
        'horizon-fog-blend': 0.5,
        'fog-ground-blend': 0.5,
      });
    }
  } else {
    map.setTerrain(null);
  }
}
