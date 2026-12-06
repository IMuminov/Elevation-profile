import { describe, expect, it, vi } from 'vitest';
import { TileCache } from '../../src/elevation/tileCache';
import { HttpError } from '../../src/util/http';

const rgbaFlat = (n = 4) => {
  const d = new Uint8ClampedArray(256 * 256 * 4);
  for (let i = 0; i < 256 * 256; i++) d.set([129, 44, 0, 255], i * 4);
  return { data: d, width: 256, height: 256, n };
};
const blob = () => new Blob(['x']);

describe('TileCache', () => {
  it('dedupes concurrent requests', async () => {
    const fetchTile = vi.fn(async () => blob());
    const c = new TileCache({ fetchTile, decodeImage: async () => rgbaFlat() });
    const [a, b] = await Promise.all([c.get(5, 1, 1), c.get(5, 1, 1)]);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
    expect(a[0]).toBe(300);
  });

  it('evicts least recently used', async () => {
    const fetchTile = vi.fn(async () => blob());
    const c = new TileCache({ fetchTile, decodeImage: async () => rgbaFlat(), maxTiles: 2 });
    await c.get(5, 0, 0);
    await c.get(5, 1, 0);
    await c.get(5, 0, 0); // refresh 0,0
    await c.get(5, 2, 0); // evicts 1,0
    expect(c.size).toBe(2);
    expect(c.has(5, 0, 0)).toBe(true);
    expect(c.has(5, 1, 0)).toBe(false);
    expect(c.has(5, 2, 0)).toBe(true);
  });

  it('caches a NaN tile on 404', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchTile = vi.fn(async (url: string) => {
      throw new HttpError(404, url);
    });
    const c = new TileCache({ fetchTile, decodeImage: async () => rgbaFlat() });
    const t = await c.get(5, 9, 9);
    expect(t[0]).toBeNaN();
    await c.get(5, 9, 9);
    expect(fetchTile).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('retries a network error once then rejects without caching', async () => {
    const fetchTile = vi.fn(async () => {
      throw new TypeError('network');
    });
    const c = new TileCache({ fetchTile, decodeImage: async () => rgbaFlat() });
    await expect(c.get(5, 1, 1)).rejects.toThrow('network');
    expect(fetchTile).toHaveBeenCalledTimes(2);
    expect(c.has(5, 1, 1)).toBe(false);
  });

  it('limits concurrency', async () => {
    let active = 0;
    let peak = 0;
    const fetchTile = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return blob();
    });
    const c = new TileCache({ fetchTile, decodeImage: async () => rgbaFlat(), concurrency: 3 });
    await Promise.all(Array.from({ length: 10 }, (_, i) => c.get(6, i, 0)));
    expect(peak).toBeLessThanOrEqual(3);
    expect(fetchTile).toHaveBeenCalledTimes(10);
  });

  it('abort rejects the caller but not other waiters', async () => {
    const c = new TileCache({ fetchTile: async () => blob(), decodeImage: async () => rgbaFlat() });
    const ctl = new AbortController();
    const a = c.get(5, 3, 3, ctl.signal);
    const b = c.get(5, 3, 3);
    ctl.abort();
    await expect(a).rejects.toMatchObject({ name: 'AbortError' });
    await expect(b).resolves.toBeInstanceOf(Float32Array);
  });
});
