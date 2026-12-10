import { GPX_MAX_BYTES } from '../config';
import { makeWaypoint, deriveWaypoints } from '../state/waypoints';
import type { Store } from '../state/store';
import { holdGpxWaypoints } from '../routing/gpxGuard';
import { announce } from '../ui/announce';
import { toast } from '../ui/toast';
import { formatCoords } from '../geocode/photon';
import type { Route } from '../types';
import { cumulativeDistances } from '../util/geo';
import { GpxError, parseGpx } from './gpx';

/** Turn a GPX file's text into the active route (provider "gpx"; no auto re-routing while it is current). */
export function applyGpx(store: Store, xml: string, fallbackName: string): void {
  const g = parseGpx(xml);
  const cum = cumulativeDistances(g.coordinates);
  const route: Route = {
    coordinates: g.coordinates,
    distance: cum[cum.length - 1] ?? 0,
    duration: 0,
    provider: 'gpx',
    summary: g.name ?? fallbackName,
  };
  const first = g.coordinates[0]!;
  const last = g.coordinates[g.coordinates.length - 1]!;
  const slots = {
    start: makeWaypoint(first, g.name ? `${g.name} (start)` : formatCoords(first)),
    via: [],
    end: makeWaypoint(last, g.name ? `${g.name} (end)` : formatCoords(last)),
  };
  const waypoints = deriveWaypoints(slots);
  holdGpxWaypoints(waypoints);
  store.set({ slots, waypoints, routes: [route], activeRouteIndex: 0, routeStatus: 'ready', routeSource: { kind: 'user' } });
  announce(`GPX imported: ${g.coordinates.length} points`);
}

export async function importGpxFile(store: Store, file: File): Promise<void> {
  try {
    if (file.size > GPX_MAX_BYTES) throw new GpxError('That GPX file is too large (max 20 MB).');
    applyGpx(store, await file.text(), file.name.replace(/\.gpx$/i, ''));
  } catch (err) {
    toast(err instanceof GpxError ? err.message : 'Could not read that GPX file.', { type: 'error' });
  }
}
