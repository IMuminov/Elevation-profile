import { describe, expect, it } from 'vitest';
import { decodeTerrarium, decodeTerrariumImage } from '../../src/elevation/terrarium';

describe('terrarium', () => {
  it('decodes known values', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(129, 44, 0)).toBe(300);
    expect(decodeTerrarium(127, 255, 0)).toBe(-1);
    expect(decodeTerrarium(128, 0, 128)).toBeCloseTo(0.5);
  });
  it('decodes images and marks transparent pixels NaN', () => {
    const rgba = new Uint8ClampedArray([129, 44, 0, 255, 128, 0, 0, 0]);
    const out = decodeTerrariumImage(rgba, 2, 1);
    expect(out[0]).toBe(300);
    expect(out[1]).toBeNaN();
  });
});
