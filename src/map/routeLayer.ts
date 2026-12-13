import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import type { LngLat, Route } from '../types';
import { bbox } from '../util/geo';
import { cssVar } from '../util/theme';
import { currentTheme, PALETTES, type PaintKey, type PaintValue } from './style';

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

function firstSymbolId(map: MlMap): string | undefined {
  return (map.getStyle().layers ?? []).find((l) => l.type === 'symbol')?.id;
}

/** Paint for the route layers in the current theme (selected route: blue with a dark outline and a halo). */
const routeColor = (): string => { try { return cssVar('--map-route'); } catch { return ''; } };

export function routePaint(): Record<string, Record<string, unknown>> {
  const p = PALETTES[currentTheme()].route;
  return {
    'route-alts-casing': { 'line-color': p.altCasing, 'line-width': 7, 'line-opacity': 0.7 },
    'route-alts': { 'line-color': p.alt, 'line-width': 4.5, 'line-opacity': 0.85 },
    'route-halo': { 'line-color': p.halo, 'line-width': 12, 'line-opacity': 0.85 },
    'route-casing': { 'line-color': p.casing, 'line-width': 8.5 },
    // the scheme's route colour (tokens.css); the palette's when the stylesheet is not there (unit tests)
    'route-line': { 'line-color': routeColor() || p.line, 'line-width': 5.5 },
  };
}

export function ensureRouteLayers(map: MlMap): void {
  if (map.getSource('route')) return;
  const before = firstSymbolId(map);
  map.addSource('route', { type: 'geojson', data: EMPTY, lineMetrics: true });
  map.addSource('route-alts', { type: 'geojson', data: EMPTY });
  const paint = routePaint();
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
  for (const id of ['route-alts-casing', 'route-alts'] as const) {
    map.addLayer({ id, type: 'line', source: 'route-alts', layout, paint: paint[id] }, before);
  }
  // toll highlights (if any) are inserted between the halo and the casing so they glow under the blue line
  for (const id of ['route-halo', 'route-casing', 'route-line'] as const) {
    map.addLayer({ id, type: 'line', source: 'route', layout, paint: paint[id] }, before);
  }
}

function applyRoutePaint(map: MlMap): void {
  for (const [id, paint] of Object.entries(routePaint())) {
    if (!map.getLayer(id)) continue;
    for (const [k, v] of Object.entries(paint)) map.setPaintProperty(id, k as PaintKey, v as PaintValue);
  }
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
    features: routes.flatMap((r, i) => (i === activeIndex ? [] : [{ ...line(r.coordinates), properties: { index: i } }])),
  });
}

export function fitRoute(map: MlMap, route: Route): void {
  if (route.coordinates.length < 2) return;
  map.fitBounds(bbox(route.coordinates), { padding: 32, duration: 900, maxZoom: 14 });
}

/** Draws the store's routes now (state may predate the map) and follows later changes. */
export function mountRouteLayer(map: MlMap, store: Store): void {
  ensureRouteLayers(map);
  let lastRoutes: Route[] | null = null;
  let lastActive: Route | null = null;
  const update = () => {
    const s = store.get();
    setRoutes(map, s.routes, s.activeRouteIndex);
    const active = s.routes[s.activeRouteIndex];
    // a new route set refits; picking an alternative or adding a candidate keeps the camera
    const fresh = s.routes !== lastRoutes && active !== lastActive;
    lastRoutes = s.routes;
    lastActive = active ?? null;
    // never yank the camera away from a live drive
    if (fresh && active && s.liveMode === 'off') {
      fitRoute(map, active);
      fitted = true;
    }
  };
  // The map's box changes after a fit when the chart opens beside it or the sidebar moves: the route is fitted again,
  // unless the user has moved the map since (their camera is theirs).
  let fitted = false;
  map.on('movestart', (e) => { if ((e as { originalEvent?: unknown }).originalEvent) fitted = false; });
  map.on('resize', () => {
    const s = store.get();
    const active = s.routes[s.activeRouteIndex];
    if (fitted && active && s.liveMode === 'off') fitRoute(map, active);
  });
  store.subscribe(['routes', 'activeRouteIndex'], update);
  update();
  window.addEventListener('ep:theme', () => applyRoutePaint(map));
  for (const id of ['route-alts', 'route-alts-casing']) {
    map.on('click', id, (e) => {
      const idx = e.features?.[0]?.properties?.index;
      if (typeof idx === 'number') store.set({ activeRouteIndex: idx });
    });
  }
  map.on('mouseenter', 'route-alts', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'route-alts', () => (map.getCanvas().style.cursor = ''));
}
