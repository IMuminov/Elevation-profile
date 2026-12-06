import { RECENT_KEY, RECENT_MAX } from '../config';
import type { Place } from '../geocode/photon';

type Kv = Pick<Storage, 'getItem' | 'setItem'>;

const isPlace = (p: unknown): p is Place => {
  if (typeof p !== 'object' || p === null) return false;
  const o = p as Record<string, unknown>;
  return (
    typeof o.label === 'string' &&
    typeof o.kind === 'string' &&
    Array.isArray(o.lngLat) &&
    o.lngLat.length === 2 &&
    o.lngLat.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
};

export function loadRecent(storage: Kv = localStorage): Place[] {
  try {
    const raw: unknown = JSON.parse(storage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isPlace).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Most-recent-first, de-duplicated by label, capped at RECENT_MAX. */
export function addRecent(place: Place, storage: Kv = localStorage): Place[] {
  const next = [place, ...loadRecent(storage).filter((p) => p.label !== place.label)].slice(0, RECENT_MAX);
  try {
    storage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked */
  }
  return next;
}
