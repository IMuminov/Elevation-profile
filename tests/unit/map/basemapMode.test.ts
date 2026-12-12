import { describe, expect, it } from 'vitest';
import { effectiveBasemap, IMAGERY_LAYERS, layerVisible } from '../../../src/map/basemapMode';
import { isOwnLayer } from '../../../src/map/style';
import { defaultState } from '../../../src/state/store';

const L = (id: string, type = 'line') => ({ id, type });

describe('imagery layers', () => {
  it('are the app\'s own, so a basemap swap keeps them', () => {
    expect(isOwnLayer(IMAGERY_LAYERS.satellite)).toBe(true);
    expect(isOwnLayer(IMAGERY_LAYERS.topo)).toBe(true);
  });
});

describe('effectiveBasemap', () => {
  it('the immersive view has its own look', () => {
    const terrain = { ...defaultState().terrain, basemap: 'topo' as const, immersiveBasemap: 'satellite' as const };
    expect(effectiveBasemap({ immersive: false, terrain })).toBe('topo');
    expect(effectiveBasemap({ immersive: true, terrain })).toBe('satellite');
  });
});

describe('layerVisible', () => {
  it('Map: the vector basemap with tint, hillshade and contours; no imagery', () => {
    expect(layerVisible(L(IMAGERY_LAYERS.satellite, 'raster'), 'map', true)).toBe(false);
    expect(layerVisible(L(IMAGERY_LAYERS.topo, 'raster'), 'map', true)).toBe(false);
    for (const id of ['elevation-tint', 'hillshade', 'contour-lines', 'contour-labels']) expect(layerVisible(L(id), 'map', true)).toBe(true);
    expect(layerVisible(L('landcover_wood', 'fill'), 'map', true)).toBe(true);
    expect(layerVisible(L('hillshade'), 'map', false)).toBe(false); // switched off in the options
  });
  it('Satellite: photos, no fills, tint, shading or contours; roads and labels stay', () => {
    expect(layerVisible(L(IMAGERY_LAYERS.satellite, 'raster'), 'satellite', true)).toBe(true);
    for (const id of ['elevation-tint', 'hillshade', 'contour-lines', 'contour-labels']) expect(layerVisible(L(id), 'satellite', true)).toBe(false);
    for (const l of [L('landcover_wood', 'fill'), L('water', 'fill'), L('building-3d', 'fill-extrusion'), L('natural_earth', 'raster'), L('bg', 'background')]) {
      expect(layerVisible(l, 'satellite', true)).toBe(false);
    }
    expect(layerVisible(L('road_motorway'), 'satellite', true)).toBe(true);
    expect(layerVisible(L('label_city', 'symbol'), 'satellite', true)).toBe(true);
  });
  it('Topo: the topo map and shading only; every basemap layer goes', () => {
    expect(layerVisible(L(IMAGERY_LAYERS.topo, 'raster'), 'topo', true)).toBe(true);
    expect(layerVisible(L('hillshade'), 'topo', true)).toBe(true);
    for (const id of ['elevation-tint', 'contour-lines', 'contour-labels', IMAGERY_LAYERS.satellite]) expect(layerVisible(L(id), 'topo', true)).toBe(false);
    for (const l of [L('road_motorway'), L('label_city', 'symbol'), L('water', 'fill')]) expect(layerVisible(l, 'topo', true)).toBe(false);
  });
  it('the route, tolls, recorded track and live position show on every look; the Illinois layer keeps its own switch', () => {
    for (const mode of ['map', 'satellite', 'topo'] as const) {
      for (const id of ['route-line', 'route-casing', 'toll-runs', 'trip-track', 'me', 'me-heading', 'hover-point']) expect(layerVisible(L(id), mode, true)).toBe(true);
      expect(layerVisible(L('idot-restrictions', 'raster'), mode, true)).toBeNull();
    }
  });
});
