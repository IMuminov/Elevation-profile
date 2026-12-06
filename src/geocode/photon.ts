import { PHOTON_URL, SEARCH_BBOX } from '../config';
import type { LngLat } from '../types';
import { fetchJson } from '../util/http';

export interface Place {
  label: string;
  lngLat: LngLat;
  kind: string;
}

export interface PhotonProps {
  name?: string | null;
  street?: string | null;
  housenumber?: string | null;
  postcode?: string | null;
  city?: string | null;
  state?: string | null;
  countrycode?: string | null;
  osm_value?: string | null;
  type?: string | null;
}

interface PhotonFeature {
  properties?: PhotonProps;
  geometry?: { type?: string; coordinates?: number[] };
}
interface PhotonResponse {
  features?: PhotonFeature[];
}

export function formatPhotonLabel(p: PhotonProps): string {
  const street = p.street ? [p.housenumber, p.street].filter(Boolean).join(' ') : null;
  const parts = [p.name || street, p.city, p.state].filter((x): x is string => !!x);
  const dedup = parts.filter((x, i) => parts.indexOf(x) === i);
  if (dedup.length === 0 && p.postcode) dedup.push(p.postcode);
  return dedup.join(', ');
}

export function parsePhotonResponse(data: PhotonResponse): Place[] {
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const f of data.features ?? []) {
    const p = f.properties ?? {};
    const c = f.geometry?.coordinates;
    if (p.countrycode !== 'US' || !c || c.length < 2) continue;
    const lng = c[0];
    const lat = c[1];
    if (typeof lng !== 'number' || typeof lat !== 'number') continue;
    const label = formatPhotonLabel(p);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, lngLat: [lng, lat], kind: p.osm_value ?? p.type ?? 'place' });
  }
  return out;
}

const COORD_RE = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/;

/** Parses "lat, lng" (as users type it) into [lng, lat]. */
export function parseCoordinateQuery(q: string): LngLat | null {
  const m = COORD_RE.exec(q);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return null;
  return [lng, lat];
}

export function formatCoords(ll: LngLat): string {
  return `${ll[1].toFixed(4)}, ${ll[0].toFixed(4)}`;
}

export async function searchPlaces(
  q: string,
  opts: { near?: LngLat; signal?: AbortSignal } = {},
): Promise<Place[]> {
  const params = new URLSearchParams({ q, limit: '8', lang: 'en', bbox: SEARCH_BBOX.join(',') });
  if (opts.near) {
    params.set('lon', String(opts.near[0]));
    params.set('lat', String(opts.near[1]));
  }
  const data = await fetchJson<PhotonResponse>(`${PHOTON_URL}/api/?${params}`, { signal: opts.signal });
  return parsePhotonResponse(data).slice(0, 6);
}

export async function reverseGeocode(lngLat: LngLat, signal?: AbortSignal): Promise<string> {
  try {
    const params = new URLSearchParams({ lat: String(lngLat[1]), lon: String(lngLat[0]), lang: 'en' });
    const data = await fetchJson<PhotonResponse>(`${PHOTON_URL}/reverse?${params}`, { signal });
    const f = data.features?.[0];
    const label = f?.properties ? formatPhotonLabel(f.properties) : '';
    return label || formatCoords(lngLat);
  } catch (err) {
    if (signal?.aborted) throw err;
    return formatCoords(lngLat);
  }
}
