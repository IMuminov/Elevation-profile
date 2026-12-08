import type { LngLat } from '../types';

export interface RouteUrlState {
  waypoints: LngLat[];
  provider: 'valhalla' | 'ors-hgv';
  units: 'imperial' | 'metric';
}

export const MAX_URL_WAYPOINTS = 5;

const fmt = (n: number) => n.toFixed(5);

/** `r=lng,lat;lng,lat&p=osrm|ors-hgv&u=i|m` (no leading `?`). */
export function encodeRouteState(s: RouteUrlState): string {
  const r = s.waypoints.map((w) => `${fmt(w[0])},${fmt(w[1])}`).join(';');
  return `r=${r}&p=${s.provider}&u=${s.units === 'metric' ? 'm' : 'i'}`;
}

function parseCoord(part: string): LngLat | null {
  const bits = part.split(',');
  if (bits.length !== 2) return null;
  const lng = Number(bits[0]);
  const lat = Number(bits[1]);
  if (!bits[0] || !bits[1] || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (Math.abs(lng) > 180 || Math.abs(lat) > 90) return null;
  return [lng, lat];
}

/** Returns null when there is no valid route (≥ 2 valid waypoints). Garbage entries are dropped. */
export function decodeRouteState(search: string): Partial<RouteUrlState> | null {
  const q = new URLSearchParams(search);
  const r = q.get('r');
  if (!r) return null;
  const waypoints = r
    .split(';')
    .map(parseCoord)
    .filter((w): w is LngLat => w !== null)
    .slice(0, MAX_URL_WAYPOINTS);
  if (waypoints.length < 2) return null;
  const out: Partial<RouteUrlState> = { waypoints };
  const p = q.get('p');
  if (p === 'osrm') out.provider = 'valhalla';
  if (p === 'valhalla' || p === 'ors-hgv') out.provider = p;
  const u = q.get('u');
  if (u === 'i') out.units = 'imperial';
  else if (u === 'm') out.units = 'metric';
  return out;
}
