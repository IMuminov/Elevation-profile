// How the shading and the colour tint are painted for each look (src/map/basemapMode.ts decides which layers show).
// Map, Satellite and Topo use the app's own shading (stronger as you zoom in, colours from the theme). The three
// relief looks re-paint the same two layers:
//  - Shaded: light from four directions, so ridges and valleys stand out on every side; no colour tint
//  - Swiss:  a softer, even shade (MapLibre's "igor" method), in the style of Swiss mapmakers; no colour tint
//  - Atlas:  classic atlas colours by height (green lowlands, tan and brown mid-heights, white peaks) with strong shading
import type { ExpressionSpecification, HillshadeLayerSpecification, Map as MlMap } from 'maplibre-gl';
import { ATLAS_RAMP, HILLSHADE_ZOOM_STOPS, TINT_ZOOM_FADE } from '../config';
import type { Basemap } from '../state/store';
import { colorReliefExpression } from './colorRamp';
import { currentTheme, PALETTES, type Theme } from './style';

/** The looks drawn by shading the vector map (pure). */
export const RELIEF_LOOKS: readonly Basemap[] = ['shaded', 'swiss', 'atlas'];
export const isReliefLook = (m: Basemap): boolean => RELIEF_LOOKS.includes(m);
/** The looks drawn from USGS raster tiles. */
export const isRasterLook = (m: Basemap): m is 'satellite' | 'topo' => m === 'satellite' || m === 'topo';

/** Relief shading grows stronger as you zoom in, so small ridges and gullies stand out. */
export function hillshadeStrength(): ExpressionSpecification {
  const stops = HILLSHADE_ZOOM_STOPS.flatMap(([z, e]) => [z, e]);
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

/** Tint opacity that fades toward high zoom so basemap detail (streets, buildings, trails) shows through. */
export function tintOpacity(base: number): ExpressionSpecification {
  const stops = TINT_ZOOM_FADE.flatMap(([z, f]) => [z, base * f]);
  return ['interpolate', ['linear'], ['zoom'], ...stops] as ExpressionSpecification;
}

export function atlasRamp(): ExpressionSpecification {
  return ['interpolate', ['linear'], ['elevation'], ...ATLAS_RAMP.flatMap(([m, c]) => [m, c])] as ExpressionSpecification;
}

const FOUR_SUNS: HillshadePaint = { 'hillshade-illumination-direction': [270, 315, 0, 45], 'hillshade-illumination-altitude': [30, 30, 30, 30] };
const ONE_SUN: HillshadePaint = { 'hillshade-illumination-direction': 335, 'hillshade-illumination-altitude': 45 };

type HillshadePaint = NonNullable<HillshadeLayerSpecification['paint']>;

export interface LookPaint {
  hillshade: HillshadePaint;
  /** the tint's colours: the app's height colours, or the atlas ramp */
  tint: 'app' | 'atlas';
}

/** The shading and tint paint for a look and theme (pure). At night the relief looks keep the theme's dark colours. */
export function lookPaint(mode: Basemap, theme: Theme): LookPaint {
  const [shadow, highlight] = PALETTES[theme].hillshade;
  const dark = theme === 'dark';
  if (mode === 'shaded') {
    return {
      tint: 'app',
      hillshade: {
        'hillshade-method': 'multidirectional', 'hillshade-exaggeration': 0.6, ...FOUR_SUNS,
        'hillshade-shadow-color': dark ? [shadow, shadow, shadow, shadow] : ['#3b4a6b', '#4a5878', '#5a6688', '#6a7498'],
        'hillshade-highlight-color': dark ? [highlight, highlight, highlight, highlight] : ['#fff8e6', '#fff4da', '#ffffff', '#fffbe8'],
      },
    };
  }
  if (mode === 'atlas') {
    return {
      tint: 'atlas',
      hillshade: {
        'hillshade-method': 'multidirectional', 'hillshade-exaggeration': 0.7, ...FOUR_SUNS,
        'hillshade-shadow-color': dark ? [shadow, shadow, shadow, shadow] : ['#2d3550', '#3a4260', '#4a5070', '#5a5e80'],
        'hillshade-highlight-color': dark ? [highlight, highlight, highlight, highlight] : ['#fffbe8', '#fff6dd', '#ffffff', '#fffaf0'],
      },
    };
  }
  if (mode === 'swiss') {
    return {
      tint: 'app',
      hillshade: {
        'hillshade-method': 'igor', 'hillshade-exaggeration': 0.9, ...ONE_SUN,
        'hillshade-shadow-color': dark ? shadow : '#3d4a66',
        'hillshade-highlight-color': dark ? highlight : '#fffdf2',
      },
    };
  }
  return {
    tint: 'app',
    hillshade: {
      'hillshade-method': 'standard', 'hillshade-exaggeration': hillshadeStrength(), ...ONE_SUN,
      'hillshade-shadow-color': shadow, 'hillshade-highlight-color': highlight,
    },
  };
}

const applied = new WeakMap<MlMap, string>();

/** Paints the shading and tint for the look; `tint` is the driver's tint strength (Map look). Cheap to call again:
 * skipped when nothing changed. */
export function applyLookPaint(map: MlMap, mode: Basemap, tint: number): void {
  const theme = currentTheme();
  const key = `${mode}|${theme}|${tint}|${map.getLayer('hillshade') ? 1 : 0}${map.getLayer('elevation-tint') ? 1 : 0}`;
  if (applied.get(map) === key) return;
  applied.set(map, key);
  const p = lookPaint(mode, theme);
  if (map.getLayer('hillshade')) {
    // the method first: several suns are only allowed with "multidirectional"
    const { 'hillshade-method': method, ...rest } = p.hillshade;
    map.setPaintProperty('hillshade', 'hillshade-method', method);
    for (const k of Object.keys(rest) as Array<keyof typeof rest>) map.setPaintProperty('hillshade', k, rest[k]);
  }
  if (map.getLayer('elevation-tint')) {
    map.setPaintProperty('elevation-tint', 'color-relief-color', p.tint === 'atlas' ? atlasRamp() : colorReliefExpression());
    map.setPaintProperty('elevation-tint', 'color-relief-opacity', p.tint === 'atlas' ? 1 : tintOpacity(tint));
  }
}

/** Forget what was painted (after the theme re-paints the shading with its own colours). */
export function lookPaintStale(map: MlMap): void {
  applied.delete(map);
}
