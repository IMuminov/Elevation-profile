import { MAX_TILES_PER_PROFILE } from '../config';
import type { LngLat } from '../types';
import { TileCache, tileCache } from './tileCache';
import { TILE_SIZE, lngLatToTilePixel, metersPerPixel, tileKey } from './tileMath';

/** Bilinear sample of a 256×256 tile at fractional pixel coords (pixel (i,j) value is taken at coordinate (i,j)). Edges are clamped. */
export function bilinear(tile: Float32Array, px: number, py: number): number {
  const fx = px;
  const fy = py;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const cl = (v: number) => Math.max(0, Math.min(TILE_SIZE - 1, v));
  const at = (x: number, y: number) => tile[cl(y) * TILE_SIZE + cl(x)] ?? NaN;
  const v00 = at(x0, y0);
  const v10 = at(x0 + 1, y0);
  const v01 = at(x0, y0 + 1);
  const v11 = at(x0 + 1, y0 + 1);
  if (Number.isNaN(v00 + v10 + v01 + v11)) {
    // nearest non-NaN of the four, preferring the closest
    const cands: Array<[number, number]> = [
      [v00, tx * tx + ty * ty],
      [v10, (1 - tx) ** 2 + ty * ty],
      [v01, tx * tx + (1 - ty) ** 2],
      [v11, (1 - tx) ** 2 + (1 - ty) ** 2],
    ];
    let best = NaN;
    let bestD = Infinity;
    for (const [v, d] of cands) {
      if (!Number.isNaN(v) && d < bestD) {
        best = v;
        bestD = d;
      }
    }
    return best;
  }
  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}

export async function sampleElevation(
  lngLat: LngLat,
  z = 12,
  cache: TileCache = tileCache,
  signal?: AbortSignal,
): Promise<number> {
  const { x, y, px, py } = lngLatToTilePixel(lngLat[0], lngLat[1], z);
  const tile = await cache.get(z, x, y, signal);
  return bilinear(tile, px, py);
}

export interface SampleManyOptions {
  cache?: TileCache;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

export async function sampleMany(
  points: LngLat[],
  z: number,
  opts: SampleManyOptions = {},
): Promise<Float32Array> {
  const cache = opts.cache ?? tileCache;
  const out = new Float32Array(points.length);
  const buckets = new Map<string, { x: number; y: number; items: Array<[number, number, number]> }>();
  points.forEach((p, i) => {
    const { x, y, px, py } = lngLatToTilePixel(p[0], p[1], z);
    const key = tileKey(z, x, y);
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { x, y, items: [] }));
    b.items.push([i, px, py]);
  });
  const total = buckets.size;
  let done = 0;
  await Promise.all(
    [...buckets.values()].map(async (b) => {
      const tile = await cache.get(z, b.x, b.y, opts.signal);
      for (const [i, px, py] of b.items) out[i] = bilinear(tile, px, py);
      opts.onProgress?.(++done, total);
    }),
  );
  return out;
}

export function estimateTileCount(routeLengthMeters: number, lat: number, z: number): number {
  return Math.ceil((routeLengthMeters / (TILE_SIZE * metersPerPixel(lat, z))) * 1.5) + 4;
}

export function chooseDemZoom(stepMeters: number, lat: number, routeLengthMeters: number): number {
  let z = 13;
  for (let c = 9; c <= 13; c++) {
    if (metersPerPixel(lat, c) <= stepMeters) {
      z = c;
      break;
    }
  }
  while (z > 8 && estimateTileCount(routeLengthMeters, lat, z) > MAX_TILES_PER_PROFILE) z--;
  return z;
}
