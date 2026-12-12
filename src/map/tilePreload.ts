// Fetches the immersive view's tiles ahead of the camera: aerial (or topo) photos and terrain in rings around the
// spot, nearest first, a few at a time. The service worker (vite.config.ts) and the browser cache keep them, so when
// the drone circles, the camera tilts or the map pans, MapLibre finds them at once instead of waiting on the server.
import type { Map as MlMap } from 'maplibre-gl';
import { PRELOAD, RASTER_BASEMAPS, TERRARIUM_URL } from '../config';
import type { Store } from '../state/store';
import { fetchResponse } from '../util/http';
import { effectiveBasemap } from './basemapMode';
import { isRasterLook } from './lookPaint';

export type Tile = readonly [z: number, x: number, y: number];

/** The tile under a point (pure; Web Mercator, XYZ). */
export function tileAt(lng: number, lat: number, z: number): [x: number, y: number] {
  const n = 2 ** z;
  const la = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n);
  return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

/** Tiles within `radius` of the point's tile at zoom z, nearest first (pure). Wraps across the antimeridian. */
export function tilesAround(lng: number, lat: number, z: number, radius: number): Tile[] {
  const n = 2 ** z;
  const [cx, cy] = tileAt(lng, lat, z);
  const out: { t: Tile; d: number }[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      if (Math.abs(dx) >= n) continue;
      out.push({ t: [z, (((cx + dx) % n) + n) % n, y], d: dx * dx + dy * dy });
    }
  }
  return out.sort((a, b) => a.d - b.d).map((o) => o.t);
}

export function tileUrl(template: string, [z, x, y]: Tile): string {
  return template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
}

/**
 * The URLs to fetch around a spot at a map zoom (pure). A 256-px raster is drawn from zoom round(zoom + 1), capped
 * at the source's max; the far ground at a steep tilt uses coarser levels. Near tiles of every level come first.
 */
export function preloadUrls(lng: number, lat: number, zoom: number, imagery: string): string[] {
  const top = Math.max(0, Math.min(RASTER_BASEMAPS.maxzoom, Math.round(zoom + 1)));
  const lists: string[][] = [];
  for (let i = 0; i < PRELOAD.imageryLevels && top - i >= 0; i++) {
    lists.push(tilesAround(lng, lat, top - i, PRELOAD.imageryRadius).map((t) => tileUrl(imagery, t)));
  }
  const demZ = Math.max(0, Math.min(15, top - 1));
  lists.push(tilesAround(lng, lat, demZ, PRELOAD.demRadius).map((t) => tileUrl(TERRARIUM_URL, t)));
  // interleave: the ring nearest the camera at every level before the outer rings
  const out: string[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i] ?? '');
  return out;
}

interface NetworkInformation { saveData?: boolean }

/** Preloads while the immersive view shows photos or topo: on entering, when a drone starts, after each move. */
export function mountTilePreload(map: MlMap, store: Store): () => void {
  const done = new Set<string>();
  let queue: string[] = [];
  let running = 0;
  let ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const pump = () => {
    while (running < PRELOAD.concurrency && queue.length) {
      const url = queue.shift() ?? '';
      if (done.has(url)) continue;
      done.add(url);
      if (done.size > PRELOAD.maxRemembered) done.clear();
      running++;
      const { signal } = ctl;
      fetchResponse(url, { timeoutMs: PRELOAD.timeoutMs, retries: 0, signal })
        .then((res) => res.arrayBuffer()) // read to the end, so the browser keeps it
        .catch(() => done.delete(url)) // a missing tile (ocean, past the data) or a blip: not worth a toast
        .finally(() => { running--; if (!signal.aborted) pump(); });
    }
  };
  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    queue = [];
    ctl.abort();
    ctl = new AbortController();
  };
  const plan = () => {
    const s = store.get();
    const mode = effectiveBasemap(s);
    const saveData = (navigator as Navigator & { connection?: NetworkInformation }).connection?.saveData === true;
    if (!s.immersive || !isRasterLook(mode) || saveData) return stop();
    const c = map.getCenter();
    queue = preloadUrls(c.lng, c.lat, map.getZoom(), RASTER_BASEMAPS[mode].tiles).filter((u) => !done.has(u));
    pump();
  };
  // at most once per settleMs: a flying drone moves the camera every frame, so waiting for quiet would never fire
  const later = () => {
    if (timer === undefined) timer = setTimeout(() => { timer = undefined; plan(); }, PRELOAD.settleMs);
  };

  const unsub = store.subscribe(['immersive', 'terrain', 'drone'], (s) => (s.immersive ? later() : stop()));
  map.on('moveend', later);
  return () => { stop(); unsub(); map.off('moveend', later); };
}
