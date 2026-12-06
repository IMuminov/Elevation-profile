export const TILE_SIZE = 256;
export const MAX_LAT = 85.05112878;

export const clampLat = (lat: number): number => Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
const wrap = (x: number, n: number): number => ((x % n) + n) % n;

export function lngLatToTileFloat(lng: number, lat: number, z: number): { xf: number; yf: number } {
  const n = 2 ** z;
  const latRad = (clampLat(lat) * Math.PI) / 180;
  const xf = ((lng + 180) / 360) * n;
  const yf = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { xf, yf: Math.max(0, Math.min(n - 1e-9, yf)) };
}

export function lngLatToTilePixel(
  lng: number,
  lat: number,
  z: number,
): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z;
  const { xf, yf } = lngLatToTileFloat(lng, lat, z);
  const xt = Math.floor(xf);
  const yt = Math.floor(yf);
  return {
    x: wrap(xt, n),
    y: yt,
    px: (xf - xt) * TILE_SIZE,
    py: (yf - yt) * TILE_SIZE,
  };
}

/** NW corner of tile (x, y) at zoom z, as [lng, lat]. */
export function tileToLngLat(x: number, y: number, z: number): [number, number] {
  const n = 2 ** z;
  const lng = (x / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lng, lat];
}

export const tileKey = (z: number, x: number, y: number): string => `${z}/${x}/${y}`;

export function metersPerPixel(lat: number, z: number): number {
  return (156543.03392 * Math.cos((clampLat(lat) * Math.PI) / 180)) / 2 ** z;
}
