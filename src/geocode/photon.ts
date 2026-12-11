import { NOMINATIM_URL, PHOTON_URL, SEARCH_BBOX, ZIP_LOOKUP_URL } from '../config';
import type { LngLat } from '../types';
import { shortPlace } from '../live/cityName';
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
  county?: string | null;
  locality?: string | null;
  district?: string | null;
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

const ZIP_RE = /^\d{5}(?:-\d{4})?$/;

/** Returns the 5-digit ZIP if the query is a US ZIP / ZIP+4, else null. */
export function parseZipQuery(q: string): string | null {
  const t = q.trim();
  return ZIP_RE.test(t) ? t.slice(0, 5) : null;
}

interface ZipResponse {
  places?: { 'place name'?: string; longitude?: string; latitude?: string; 'state abbreviation'?: string }[];
}

export function parseZipResponse(zip: string, data: ZipResponse): Place[] {
  const out: Place[] = [];
  for (const pl of data.places ?? []) {
    const lng = Number(pl.longitude);
    const lat = Number(pl.latitude);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const where = [pl['place name'], pl['state abbreviation']].filter(Boolean).join(', ');
    out.push({ label: where ? `${zip} · ${where}` : zip, lngLat: [lng, lat], kind: 'postcode' });
  }
  return out;
}

interface NominatimHit {
  lat?: string;
  lon?: string;
  display_name?: string;
  type?: string;
}

export function parseNominatimResponse(data: NominatimHit[]): Place[] {
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const r of data) {
    const lng = Number(r.lon);
    const lat = Number(r.lat);
    const label = (r.display_name ?? '').replace(/, United States$/, '');
    if (!label || !Number.isFinite(lng) || !Number.isFinite(lat) || seen.has(label)) continue;
    seen.add(label);
    out.push({ label, lngLat: [lng, lat], kind: r.type ?? 'place' });
  }
  return out;
}

async function searchPhoton(q: string, opts: { near?: LngLat; signal?: AbortSignal }): Promise<Place[]> {
  const params = new URLSearchParams({ q, limit: '8', lang: 'en', bbox: SEARCH_BBOX.join(',') });
  if (opts.near) {
    params.set('lon', String(opts.near[0]));
    params.set('lat', String(opts.near[1]));
  }
  const data = await fetchJson<PhotonResponse>(`${PHOTON_URL}/api/?${params}`, { signal: opts.signal });
  return parsePhotonResponse(data).slice(0, 6);
}

async function searchNominatim(q: string, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '6', countrycodes: 'us' });
  const data = await fetchJson<NominatimHit[]>(`${NOMINATIM_URL}/search?${params}`, { signal });
  return parseNominatimResponse(data);
}

export async function searchPlaces(
  q: string,
  opts: { near?: LngLat; signal?: AbortSignal } = {},
): Promise<Place[]> {
  const zip = parseZipQuery(q);
  if (zip) {
    try {
      const hit = parseZipResponse(
        zip,
        await fetchJson<ZipResponse>(`${ZIP_LOOKUP_URL}/${zip}`, { signal: opts.signal }),
      );
      if (hit.length) return hit;
    } catch (err) {
      if (opts.signal?.aborted) throw err;
    }
    return searchNominatim(zip, opts.signal);
  }
  try {
    const res = await searchPhoton(q, opts);
    if (res.length) return res;
  } catch (err) {
    if (opts.signal?.aborted) throw err;
  }
  return searchNominatim(q, opts.signal);
}

/** The short "City, ST" of a position (null when none is known or the request fails): for the live place name. */
export async function reverseCity(lngLat: LngLat, signal?: AbortSignal): Promise<string | null> {
  try {
    const params = new URLSearchParams({ lat: String(lngLat[1]), lon: String(lngLat[0]), lang: 'en' });
    const data = await fetchJson<PhotonResponse>(`${PHOTON_URL}/reverse?${params}`, { signal });
    const p = data.features?.[0]?.properties;
    return p && p.countrycode === 'US' ? shortPlace(p) : null;
  } catch {
    return null;
  }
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
