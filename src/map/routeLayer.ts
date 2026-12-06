import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import type { LngLat, Route } from '../types';
import { bboxOf } from '../util/geo';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

function firstSymbolId(map: MlMap): string | undefined {
  return (map.getStyle().layers ?? []).find((l) => l.type === 'symbol')?.id;
}

export function ensureRouteLayers(map: MlMap): void {
  if (map.getSource('route')) return;
  const before = firstSymbolId(map);
  map.addSource('route', { type: 'geojson', data: EMPTY, lineMetrics: true });
  map.addSource('route-alts', { type: 'geojson', data: EMPTY });
  map.addLayer(
    {
      id: 'route-alts',
      type: 'line',
      source: 'route-alts',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#7a7a7a', 'line-width': 4, 'line-opacity': 0.8 },
    },
    before,
  );
  map.addLayer(
    {
      id: 'route-casing',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 9 },
    },
    before,
  );
  map.addLayer(
    {
      id: 'route-line',
      type: 'line',
      source: 'route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#1565c0', 'line-width': 5 },
    },
    before,
  );
}

const line = (coordinates: LngLat[]): Feature<LineString> => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'LineString', coordinates },
});

export function setRoutes(map: MlMap, routes: Route[], activeIndex: number): void {
  ensureRouteLayers(map);
  const active = routes[activeIndex];
  (map.getSource('route') as GeoJSONSource).setData(active ? line(active.coordinates) : EMPTY);
  (map.getSource('route-alts') as GeoJSONSource).setData({
    type: 'FeatureCollection',
    features: routes.flatMap((r, i) =>
      i === activeIndex ? [] : [{ ...line(r.coordinates), properties: { index: i } }],
    ),
  });
}

export function fitRoute(map: MlMap, route: Route): void {
  if (route.coordinates.length < 2) return;
  const panel = document.querySelector('.route-panel')?.getBoundingClientRect();
  const narrow = window.innerWidth < 700;
  map.fitBounds(bboxOf(route.coordinates), {
    padding: narrow
      ? { top: (panel?.bottom ?? 0) + 20, bottom: 40, left: 20, right: 20 }
      : { top: 60, bottom: 60, left: (panel?.right ?? 0) + 30, right: 70 },
    duration: 900,
    maxZoom: 14,
  });
}

export function mountRouteLayer(map: MlMap, store: Store): void {
  ensureRouteLayers(map);
  let lastRoutes: Route[] | null = null;
  const update = () => {
    const s = store.get();
    setRoutes(map, s.routes, s.activeRouteIndex);
    const fresh = s.routes !== lastRoutes;
    lastRoutes = s.routes;
    const active = s.routes[s.activeRouteIndex];
    if (fresh && active) fitRoute(map, active);
  };
  store.subscribe(['routes', 'activeRouteIndex'], update);
  map.on('click', 'route-alts', (e) => {
    const idx = e.features?.[0]?.properties?.index;
    if (typeof idx === 'number') store.set({ activeRouteIndex: idx });
  });
  map.on('mouseenter', 'route-alts', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'route-alts', () => (map.getCanvas().style.cursor = ''));
}
