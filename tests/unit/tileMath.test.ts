import { describe, expect, it } from 'vitest';
import {
  clampLat,
  lngLatToTileFloat,
  lngLatToTilePixel,
  metersPerPixel,
  tileKey,
  tileToLngLat,
} from '../../src/elevation/tileMath';

describe('tileMath', () => {
  it('maps lng/lat to tiles', () => {
    expect(lngLatToTilePixel(0, 0, 0)).toMatchObject({ x: 0, y: 0 });
    const t = lngLatToTilePixel(0, 0, 1);
    expect(t.x).toBe(1);
    expect(t.y).toBe(1);
    expect(t.px).toBeCloseTo(0);
    expect(t.py).toBeCloseTo(0);
  });
  it('known tile: Denver z10', () => {
    const t = lngLatToTilePixel(-104.9903, 39.7392, 10);
    expect(t.x).toBe(213);
    expect(t.y).toBe(388);
  });
  it('roundtrips tile NW corner', () => {
    const [lng, lat] = tileToLngLat(211, 388, 10);
    const f = lngLatToTileFloat(lng, lat, 10);
    expect(f.xf).toBeCloseTo(211, 6);
    expect(f.yf).toBeCloseTo(388, 6);
  });
  it('wraps x and clamps latitude', () => {
    expect(lngLatToTilePixel(-181, 0, 2).x).toBe(3);
    expect(lngLatToTilePixel(181, 0, 2).x).toBe(0);
    expect(clampLat(90)).toBeCloseTo(85.05112878);
    expect(lngLatToTilePixel(0, 90, 3).y).toBe(0);
    expect(lngLatToTilePixel(0, -90, 3).y).toBe(7);
  });
  it('key and meters per pixel', () => {
    expect(tileKey(3, 1, 2)).toBe('3/1/2');
    expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03392);
    expect(metersPerPixel(60, 0)).toBeCloseTo(156543.03392 / 2, 2);
  });
});
