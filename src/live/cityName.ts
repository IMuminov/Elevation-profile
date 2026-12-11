// "Where am I" for the dashboard chart: the short "City, ST" of the live position. Pure helpers plus a tracker that asks
// the geocoder sparingly (only after moving a while) and changes its answer only when a new place really appears.
import { stateCode } from '../geocode/states';
import type { LngLat } from '../types';
import { haversine } from '../util/geo';

export interface PlaceProps {
  city?: string | null;
  locality?: string | null;
  district?: string | null;
  county?: string | null;
  state?: string | null;
}

const clean = (x: string | null | undefined): string | null => (x && x.trim() ? x.trim() : null);

/** "Toledo, OH". Without a city: the locality, else the county ("Lorain Co., OH"). null when there is nothing to name. */
export function shortPlace(p: PlaceProps): string | null {
  const county = clean(p.county);
  const name = clean(p.city) ?? clean(p.locality) ?? clean(p.district) ?? (county ? `${county.replace(/\s+County$/i, '')} Co.` : null);
  if (!name) return null;
  const st = stateCode(p.state);
  return st ? `${name}, ${st}` : name;
}

/**
 * Fits "City, ST" into `maxPx`: the whole name when it fits, else the city cut short with an ellipsis and the state kept
 * ("Elizabe…, PA"); the state is dropped last, and then only the cut city shows. `width` measures a string in px.
 */
export function fitPlace(name: string, maxPx: number, width: (text: string) => number): string {
  if (width(name) <= maxPx) return name;
  const i = name.lastIndexOf(', ');
  const city = i < 0 ? name : name.slice(0, i);
  const tail = i < 0 ? '' : name.slice(i);
  for (const t of [tail, '']) {
    for (let k = city.length - 1; k >= 3; k--) {
      const text = `${city.slice(0, k).trimEnd()}…${t}`;
      if (width(text) <= maxPx) return text;
    }
  }
  return `${city.slice(0, 3)}…`;
}

export interface CityTrackerOptions {
  /** Resolves a position to a short place name (null: nothing found or the request failed). */
  lookup(at: LngLat): Promise<string | null>;
  onChange(name: string): void;
  /** Asks again only after moving this far from the last asked position (meters). */
  minMoveM: number;
  /** …and not more often than this (ms). */
  minGapMs: number;
  now(): number;
}

export interface CityTracker {
  /** Feed every position fix. */
  update(at: LngLat): void;
  /** Forget everything (driving stopped): the next fix asks at once. */
  reset(): void;
  current(): string | null;
}

export function createCityTracker(o: CityTrackerOptions): CityTracker {
  let shown: string | null = null;
  let askedAt: LngLat | null = null;
  let askedTime = -Infinity;
  let busy = false;
  let epoch = 0;
  return {
    update(at) {
      if (busy) return;
      if (askedAt && (haversine(askedAt, at) < o.minMoveM || o.now() - askedTime < o.minGapMs)) return;
      busy = true;
      askedAt = at;
      askedTime = o.now();
      const mine = epoch;
      o.lookup(at).then(
        (name) => {
          busy = false;
          if (mine !== epoch || !name || name === shown) return; // keep the old one when nothing new is known
          shown = name;
          o.onChange(name);
        },
        () => { busy = false; },
      );
    },
    reset() {
      epoch++;
      shown = null;
      askedAt = null;
      askedTime = -Infinity;
      busy = false;
    },
    current: () => shown,
  };
}
