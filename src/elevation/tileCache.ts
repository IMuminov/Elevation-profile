import { TERRARIUM_URL, TILE_CACHE_MAX, TILE_FETCH_CONCURRENCY } from '../config';
import { HttpError, fetchResponse } from '../util/http';
import { decodeElevationTile, type DecodedImage } from './decodeImage';
import { decodeTerrariumImage } from './terrarium';
import { tileKey } from './tileMath';

export interface TileCacheDeps {
  fetchTile: (url: string, signal?: AbortSignal) => Promise<Blob>;
  decodeImage: (blob: Blob) => Promise<DecodedImage>;
  urlTemplate: string;
  maxTiles: number;
  concurrency: number;
}

const defaultFetchTile = async (url: string, signal?: AbortSignal): Promise<Blob> => {
  const res = await fetchResponse(url, { signal, retries: 0, timeoutMs: 20000 });
  return res.blob();
};

export class TileCache {
  private readonly deps: TileCacheDeps;
  private readonly cache = new Map<string, Float32Array>();
  private readonly inflight = new Map<string, Promise<Float32Array>>();
  private readonly warned = new Set<string>();
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(deps: Partial<TileCacheDeps> = {}) {
    this.deps = {
      fetchTile: defaultFetchTile,
      decodeImage: decodeElevationTile,
      urlTemplate: TERRARIUM_URL,
      maxTiles: TILE_CACHE_MAX,
      concurrency: TILE_FETCH_CONCURRENCY,
      ...deps,
    };
  }

  get size(): number {
    return this.cache.size;
  }

  has(z: number, x: number, y: number): boolean {
    return this.cache.has(tileKey(z, x, y));
  }

  clear(): void {
    this.cache.clear();
  }

  get(z: number, x: number, y: number, signal?: AbortSignal): Promise<Float32Array> {
    const key = tileKey(z, x, y);
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return Promise.resolve(hit);
    }
    let p = this.inflight.get(key);
    if (!p) {
      p = this.load(key, z, x, y).finally(() => this.inflight.delete(key));
      this.inflight.set(key, p);
    }
    return signal ? raceAbort(p, signal) : p;
  }

  private store(key: string, tile: Float32Array): void {
    this.cache.set(key, tile);
    while (this.cache.size > this.deps.maxTiles) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.deps.concurrency) {
      this.active++;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }

  private nanTile(key: string, why: unknown): Float32Array {
    if (!this.warned.has(key)) {
      this.warned.add(key);
      console.warn(`Elevation tile ${key} unavailable`, why);
    }
    return new Float32Array(256 * 256).fill(NaN);
  }

  private async load(key: string, z: number, x: number, y: number): Promise<Float32Array> {
    const url = this.deps.urlTemplate
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
    await this.acquire();
    try {
      let blob: Blob | undefined;
      for (let attempt = 0; ; attempt++) {
        try {
          blob = await this.deps.fetchTile(url);
          break;
        } catch (err) {
          if (err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 429) {
            const tile = this.nanTile(key, err);
            this.store(key, tile);
            return tile;
          }
          if (attempt >= 1) throw err;
        }
      }
      let tile: Float32Array;
      try {
        const img = await this.deps.decodeImage(blob);
        tile = decodeTerrariumImage(img.data, img.width, img.height);
      } catch (err) {
        tile = this.nanTile(key, err);
      }
      this.store(key, tile);
      return tile;
    } finally {
      this.release();
    }
  }
}

function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

export const tileCache = new TileCache();
