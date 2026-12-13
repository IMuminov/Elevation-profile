import { describe, expect, it } from 'vitest';
import { layerVisible, SATELLITE_LAYER } from '../../../src/map/basemapMode';
import { isOwnLayer } from '../../../src/map/style';
import { BASEMAPS } from '../../../src/state/store';

const L = (id: string, type = 'line') => ({ id, type });

describe('the two looks', () => {
  it('are Map and Satellite', () => {
    expect(BASEMAPS).toEqual(['map', 'satellite']);
  });
  it('the photos are the app\'s own layer, so a basemap swap keeps them', () => {
    expect(isOwnLayer(SATELLITE_LAYER)).toBe(true);
  });
});

describe('layerVisible', () => {
  it('Map: the vector basemap with the height colours and the shading; no photos', () => {
    expect(layerVisible(L(SATELLITE_LAYER, 'raster'), 'map')).toBe(false);
    for (const id of ['elevation-tint', 'hillshade']) expect(layerVisible(L(id), 'map')).toBe(true);
    for (const l of [L('landcover_wood', 'fill'), L('water', 'fill'), L('bg', 'background'), L('road_motorway'), L('label_city', 'symbol')]) {
      expect(layerVisible(l, 'map')).toBe(true);
    }
  });
  it('Satellite: photos, no fills, colours or shading; roads and labels stay', () => {
    expect(layerVisible(L(SATELLITE_LAYER, 'raster'), 'satellite')).toBe(true);
    for (const id of ['elevation-tint', 'hillshade']) expect(layerVisible(L(id), 'satellite')).toBe(false);
    for (const l of [L('landcover_wood', 'fill'), L('water', 'fill'), L('building-3d', 'fill-extrusion'), L('some_raster', 'raster'), L('bg', 'background')]) {
      expect(layerVisible(l, 'satellite')).toBe(false);
    }
    expect(layerVisible(L('road_motorway'), 'satellite')).toBe(true);
    expect(layerVisible(L('label_city', 'symbol'), 'satellite')).toBe(true);
  });
  it('the route, tolls, recorded track and live position show on both looks', () => {
    for (const mode of BASEMAPS) {
      for (const id of ['route-line', 'route-casing', 'toll-runs', 'trip-track', 'me', 'me-heading', 'hover-point']) expect(layerVisible(L(id), mode)).toBe(true);
    }
  });
});
