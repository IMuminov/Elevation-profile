import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import type { RouteTolls } from '../tolls/match';
import type { TollStore } from '../tolls/state';
import type { LngLat, Route } from '../types';
import { cumulativeDistances, interpolate } from '../util/geo';
import { currentTheme, PALETTES } from './style';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

const seg = (coordinates: LngLat[], priced: boolean): Feature<LineString> => ({
  type: 'Feature',
  properties: { priced },
  geometry: { type: 'LineString', coordinates },
});

/** The part of a polyline between two along-route distances (m). */
export function sliceAlong(coords: LngLat[], from: number, to: number, cum = cumulativeDistances(coords)): LngLat[] {
  const out: LngLat[] = [];
  const at = (d: number): LngLat => {
    let i = 1;
    while (i < cum.length - 1 && cum[i]! < d) i++;
    const span = cum[i]! - cum[i - 1]! || 1;
    return interpolate(coords[i - 1]!, coords[i]!, Math.min(1, Math.max(0, (d - cum[i - 1]!) / span)));
  };
  out.push(at(from));
  for (let i = 0; i < coords.length; i++) if (cum[i]! > from && cum[i]! < to) out.push(coords[i]!);
  out.push(at(to));
  return out;
}

/**
 * Tolled stretches of the selected route: the router's toll flags as soon as the route exists, then, once the
 * tariffs are matched, only what is actually charged (a flagged approach that is not charged is dropped).
 */
export function tollFeatures(route: Route | undefined, tolls: RouteTolls | null): FeatureCollection {
  if (!route?.tollRuns?.length) return EMPTY;
  const coords = route.coordinates;
  if (!tolls) {
    return {
      type: 'FeatureCollection',
      features: route.tollRuns.map((r) => seg(coords.slice(r.from, r.to + 1), false)),
    };
  }
  const cum = cumulativeDistances(coords);
  return {
    type: 'FeatureCollection',
    features: tolls.charges
      .filter((c) => c.kind !== 'no-charge' && c.to > c.from)
      .map((c) => seg(sliceAlong(coords, c.from, c.to, cum), c.quote?.amount != null)),
  };
}

export function mountTollLayer(map: MlMap, store: Store, tolls: TollStore): void {
  const color = () => PALETTES[currentTheme()].toll;
  const ensure = () => {
    if (map.getSource('toll-runs')) return;
    map.addSource('toll-runs', { type: 'geojson', data: EMPTY });
    // under the selected route's casing, above its halo: an amber glow along the blue line
    map.addLayer(
      {
        id: 'toll-runs',
        type: 'line',
        source: 'toll-runs',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': color(), 'line-width': 15, 'line-opacity': ['case', ['get', 'priced'], 0.85, 0.6] },
      },
      map.getLayer('route-casing') ? 'route-casing' : undefined,
    );
  };
  const update = () => {
    ensure();
    const s = store.get();
    const i = s.activeRouteIndex;
    const t = tolls.get();
    (map.getSource('toll-runs') as GeoJSONSource).setData(tollFeatures(s.routes[i], t.status === 'ready' ? (t.results[i] ?? null) : null));
  };
  store.subscribe(['routes', 'activeRouteIndex'], update);
  tolls.subscribe(update);
  window.addEventListener('ep:theme', () => {
    if (map.getLayer('toll-runs')) map.setPaintProperty('toll-runs', 'line-color', color());
  });
  update();
}
