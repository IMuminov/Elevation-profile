import { TOLL_INDEX_URL } from '../config';
import { fetchJson } from '../util/http';
import type { Facility, TariffIndex, TariffRegion } from './types';

type Bbox = [number, number, number, number];
const overlaps = (a: Bbox, b: Bbox) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

const contains = (outer: Bbox, inner: Bbox) => outer[0] <= inner[0] && outer[1] <= inner[1] && inner[2] <= outer[2] && inner[3] <= outer[3];

/**
 * True when `target` lies inside the extent (bounding hull) of the given region boxes. Regions are split by area, so a
 * trip from Ohio to New Jersey is judged against the extent of the regions it overlaps together, as it was against
 * the single OH–PA–NJ region before the split.
 */
export function withinExtent(rects: Bbox[], target: Bbox): boolean {
  if (!rects.length) return false;
  const hull: Bbox = [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
  return contains(hull, target);
}

export interface TariffLoader {
  /** Facilities of every region that overlaps `bbox`, plus whether one region covers all of it. */
  forBbox(bbox: Bbox, signal?: AbortSignal): Promise<{ facilities: Facility[]; covered: boolean }>;
}

/**
 * Loads only the regional tariff files a route needs (by bounding box), once per session.
 * Files are static and versioned by name, so the service worker can cache them at runtime.
 */
export function createTariffLoader(
  get: <T>(url: string, signal?: AbortSignal) => Promise<T> = (url, signal) => fetchJson(url, { signal, timeoutMs: 15000 }),
  indexUrl = TOLL_INDEX_URL,
): TariffLoader {
  let index: Promise<TariffIndex> | null = null;
  const regions = new Map<string, Promise<TariffRegion>>();
  const base = new URL(indexUrl, document.baseURI);
  return {
    async forBbox(bbox, signal) {
      index ??= get<TariffIndex>(base.href, signal).catch((e: unknown) => {
        index = null; // retry next time
        throw e;
      });
      const idx = await index;
      const want = idx.regions.filter((r) => overlaps(r.bbox, bbox));
      const loaded = await Promise.all(
        want.map((r) => {
          let p = regions.get(r.file);
          if (!p) {
            p = get<TariffRegion>(new URL(r.file, base).href, signal);
            p.catch(() => regions.delete(r.file));
            regions.set(r.file, p);
          }
          return p;
        }),
      );
      // a route that leaves the covered area may use facilities we hold no data for: not "verified" toll-free
      return { facilities: loaded.flatMap((r) => r.facilities), covered: withinExtent(want.map((r) => r.bbox), bbox) };
    },
  };
}
