import { describe, expect, it, vi } from 'vitest';
import { TileCache } from '../../src/elevation/tileCache';
import {
  bilinear,
  chooseDemZoom,
  estimateTileCount,
  sampleElevation,
  sampleMany,
} from '../../src/elevation/sampler';
import { lngLatToTilePixel } from '../../src/elevation/tileMath';

/** Synthetic tile where elevation = x + 2y, encoded as Terrarium. */
function syntheticRgba() {
  const d = new Uint8ClampedArray(256 * 256 * 4);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const v = x + 2 * y + 32768;
      d.set([Math.floor(v / 256), Math.floor(v % 256), 0, 255], (y * 256 + x) * 4);
    }
  return { data: d, width: 256, height: 256 };
}
const mkCache = () => {
  const fetchTile = vi.fn(async () => new Blob(['x']));
  return { fetchTile, cache: new TileCache({ fetchTile, decodeImage: async () => syntheticRgba() }) };
};

describe('bilinear', () => {
  const tile = new Float32Array(256 * 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) tile[y * 256 + x] = x + 2 * y;
  it('is exact for a linear surface', () => {
    expect(bilinear(tile, 10.25, 20.75)).toBeCloseTo(10.25 + 2 * 20.75, 5);
    expect(bilinear(tile, 100, 100)).toBeCloseTo(300);
  });
  it('clamps at tile edges', () => {
    expect(bilinear(tile, 255.9, 255.9)).toBeCloseTo(255 + 510);
    expect(bilinear(tile, 0, 0)).toBe(0);
  });
  it('falls back to nearest non-NaN', () => {
    const t = new Float32Array(256 * 256).fill(NaN);
    t[0] = 7;
    expect(bilinear(t, 0.2, 0.2)).toBe(7);
    expect(bilinear(new Float32Array(256 * 256).fill(NaN), 5, 5)).toBeNaN();
  });
});

describe('sampling', () => {
  it('samples a single point', async () => {
    const { cache } = mkCache();
    const ll: [number, number] = [-100, 40];
    const { px, py } = lngLatToTilePixel(ll[0], ll[1], 12);
    const v = await sampleElevation(ll, 12, cache);
    expect(v).toBeCloseTo(Math.min(px, 255) + 2 * Math.min(py, 255), 1);
  });
  it('sampleMany fetches each tile once and reports progress', async () => {
    const { cache, fetchTile } = mkCache();
    const pts: Array<[number, number]> = [
      [-100, 40],
      [-100.0001, 40.0001],
      [-100.0002, 40.0002],
      [-90, 35],
    ];
    const progress: number[] = [];
    const out = await sampleMany(pts, 12, { cache, onProgress: (d) => progress.push(d) });
    expect(out.length).toBe(4);
    expect(fetchTile).toHaveBeenCalledTimes(2);
    expect(progress).toEqual([1, 2]);
  });
});

describe('chooseDemZoom', () => {
  it('picks a zoom whose resolution is at least the step, within [9,13]', () => {
    expect(chooseDemZoom(25, 40, 10_000)).toBe(13);
    expect(chooseDemZoom(100, 40, 10_000)).toBe(11);
  });
  it('lowers zoom for long routes', () => {
    const z = chooseDemZoom(25, 40, 3_000_000);
    expect(z).toBeLessThan(13);
    expect(z).toBeGreaterThanOrEqual(8);
    expect(estimateTileCount(3_000_000, 40, z)).toBeLessThanOrEqual(600);
  });
});
