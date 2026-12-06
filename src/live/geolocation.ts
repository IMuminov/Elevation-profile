import type { Store } from '../state/store';
import type { GeoFix } from '../types';
import { toast } from '../ui/toast';

export function toGeoFix(pos: GeolocationPosition): GeoFix {
  const { longitude, latitude, accuracy, heading, speed } = pos.coords;
  return {
    lngLat: [longitude, latitude],
    accuracy,
    heading: heading == null || Number.isNaN(heading) ? null : heading,
    speed: speed == null || Number.isNaN(speed) ? null : speed,
    timestamp: pos.timestamp,
  };
}

export function geoErrorMessage(code: number): string {
  if (code === 1) return 'Location permission denied. Allow location access in your browser settings.';
  if (code === 2) return 'Your position is unavailable right now. Still trying…';
  return 'Timed out waiting for a GPS fix. Still trying…';
}

/** Starts watching the GPS; returns a stop function. */
export function startGps(store: Store): () => void {
  if (!('geolocation' in navigator)) {
    toast('Geolocation is not available on this device', { type: 'error' });
    store.set({ liveMode: 'off' });
    return () => {};
  }
  const id = navigator.geolocation.watchPosition(
    (pos) => store.set({ position: toGeoFix(pos), lastFixAt: Date.now() }),
    (err) => {
      toast(geoErrorMessage(err.code), { type: 'error', timeoutMs: 6000 });
      if (err.code === 1) store.set({ liveMode: 'off' });
    },
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
  );
  return () => navigator.geolocation.clearWatch(id);
}
