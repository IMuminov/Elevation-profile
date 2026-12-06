import type { LngLat, Profile, Route } from '../types';

export interface ParsedGpx {
  name?: string;
  coordinates: LngLat[];
  /** Optional GPX elevations (m), same length as coordinates, or null when absent. */
  elevations: number[] | null;
}

export class GpxError extends Error {}

const num = (s: string | null): number => (s === null || s.trim() === '' ? NaN : Number(s));

function points(doc: Document, tag: string): Element[] {
  return Array.from(doc.getElementsByTagName(tag));
}

export function parseGpx(xml: string): ParsedGpx {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0 || doc.documentElement.localName !== 'gpx') {
    throw new GpxError('This file is not a valid GPX file.');
  }
  const els = [points(doc, 'trkpt'), points(doc, 'rtept'), points(doc, 'wpt')].find((l) => l.length >= 2);
  const coordinates: LngLat[] = [];
  const elevations: number[] = [];
  let allEle = true;
  for (const el of els ?? []) {
    const lat = num(el.getAttribute('lat'));
    const lon = num(el.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    coordinates.push([lon, lat]);
    const ele = num(el.getElementsByTagName('ele')[0]?.textContent ?? null);
    if (Number.isFinite(ele)) elevations.push(ele);
    else allEle = false;
  }
  if (coordinates.length < 2) throw new GpxError('The GPX file needs at least 2 track points.');
  const name = doc.querySelector('trk > name, rte > name, metadata > name')?.textContent?.trim() || undefined;
  return { name, coordinates, elevations: allEle ? elevations : null };
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toGpx(route: Route, profile: Profile | null | undefined, name: string): string {
  const pts = profile
    ? profile.points.map(
        (p) =>
          `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}"><ele>${p.e.toFixed(1)}</ele></trkpt>`,
      )
    : route.coordinates.map((c) => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}"></trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="US Elevation Profile" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${esc(name)}</name><trkseg>
${pts.join('\n')}
</trkseg></trk>
</gpx>
`;
}
