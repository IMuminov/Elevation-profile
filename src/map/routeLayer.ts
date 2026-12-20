import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import type { LngLat, Route } from '../types';
import { bbox } from '../util/geo';
import { createFitKeeper, type Box } from './fitKeeper';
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

/**
 * Fits the map to the routes (the whole trip with every way offered, for planning). Its camera events carry
 * `routeFit`, so the fit keeper knows the move is the fit itself.
 */
export function fitRoute(map: MlMap, routes: Route | readonly Route[]): void {
  const coords = (Array.isArray(routes) ? routes : [routes]).flatMap((r: Route) => r.coordinates);
  if (coords.length < 2) return;
  map.fitBounds(bbox(coords), { padding: 32, duration: 900, maxZoom: 14 }, { routeFit: true });
}

/** Draws the store's routes now (state may predate the map) and follows later changes. */
export function mountRouteLayer(map: MlMap, store: Store): void {
  ensureRouteLayers(map);
  let lastRoutes: Route[] | null = null;
  let lastActive: Route | null = null;
  // The visible part of the map changes after a fit: on a phone the bottom sheet opens as the route arrives (the map's
  // padding), elsewhere the chart opens beside it or the sidebar moves (the map's size). The route is fitted again
  // each time, unless the user or other code has moved the camera since (src/map/fitKeeper.ts).
  const keeper = createFitKeeper();
  const box = (): Box => {
    const c = map.getCanvas();
    return { width: c.clientWidth, height: c.clientHeight, padding: map.getPadding() };
  };
  const fit = (routes: readonly Route[]) => {
    keeper.fitted(box());
    fitRoute(map, routes);
  };
  // Refit once the event that asked for it is over: a fit started inside MapLibre's own jumpTo or resize could be
  // cancelled by it. One frame also gathers the padding steps of a sheet that is still moving.
  let refitFrame = 0;
  const refitSoon = () => {
    if (refitFrame) return;
    refitFrame = requestAnimationFrame(() => {
      refitFrame = 0;
      const s = store.get();
      const active = s.routes[s.activeRouteIndex];
      const b = box();
      // a hidden map (a phone's full-screen graph) has no room to fit into; its return to view refits
      if (keeper.active && active && s.liveMode === 'off' && b.width > 0 && b.height > 0) fit(s.routes);
    });
  };
  const update = () => {
    const s = store.get();
    setRoutes(map, s.routes, s.activeRouteIndex);
    const active = s.routes[s.activeRouteIndex];
    // a new route set refits; picking an alternative or adding a candidate keeps the camera
    const fresh = s.routes !== lastRoutes && active !== lastActive;
    // another way to go was added: take it in too, unless the user has moved the map since
    const added = s.routes !== lastRoutes && !fresh && keeper.active;
    lastRoutes = s.routes;
    lastActive = active ?? null;
    // never yank the camera away from a live drive
    if ((fresh || added) && active && s.liveMode === 'off') fit(s.routes);
  };
  // driving stopped: back to the whole trip
  let wasLive = store.get().liveMode !== 'off';
  store.subscribe(['liveMode'], (s) => {
    const live = s.liveMode !== 'off';
    if (wasLive && !live && s.routes[s.activeRouteIndex]) fit(s.routes);
    wasLive = live;
  });
  map.on('movestart', (e) => {
    const ev = e as { originalEvent?: unknown; routeFit?: unknown };
    keeper.moveStart(ev.originalEvent != null, ev.routeFit === true);
  });
  map.on('moveend', () => {
    if (keeper.moveEnd(box())) refitSoon();
  });
  map.on('resize', () => {
    if (keeper.resized(box())) refitSoon();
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
