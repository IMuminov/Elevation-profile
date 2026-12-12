// Google's polyline encoding at 1e6 precision (Valhalla's `polyline6`), [lng, lat] in: fixtures for the router's parser.
import type { LngLat } from '../../src/types';

export function encodePolyline6(coords: readonly LngLat[]): string {
  let out = '';
  let pLat = 0, pLng = 0;
  const enc = (v: number): void => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 0x20) { out += String.fromCharCode((0x20 | (n & 0x1f)) + 63); n >>>= 5; }
    out += String.fromCharCode(n + 63);
  };
  for (const [lng, lat] of coords) {
    const a = Math.round(lat * 1e6), b = Math.round(lng * 1e6);
    enc(a - pLat); enc(b - pLng);
    pLat = a; pLng = b;
  }
  return out;
}
