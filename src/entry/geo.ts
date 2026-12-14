// "Here": the browser's position, asked when saving. Injectable so tests and the sheet need no real GPS.
export interface Here { lat: number; lng: number }
export type HereFinder = (timeoutMs: number) => Promise<Here | null>;

export const browserHere: HereFinder = (timeoutMs) => new Promise((resolve) => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) { resolve(null); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: Math.round(p.coords.latitude * 1e5) / 1e5, lng: Math.round(p.coords.longitude * 1e5) / 1e5 }),
    () => resolve(null),
    { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60_000 },
  );
});
