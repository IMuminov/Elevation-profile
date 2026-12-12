import type {
  LayerSpecification,
  Map as MlMap,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';

export type Theme = 'light' | 'dark';
export type PaintKey = Parameters<MlMap['setPaintProperty']>[1];
export type PaintValue = Parameters<MlMap['setPaintProperty']>[2];

/** Glyphs for the start-up style (also used by our own symbol layers before the basemap arrives). */
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Layers the app adds. They survive basemap swaps; everything else belongs to the basemap. */
const UNDER_ROADS = new Set(['imagery-satellite', 'imagery-topo', 'elevation-tint', 'hillshade', 'contour-lines', 'idot-restrictions']);
const TOP = new Set(['hover-point', 'me-accuracy', 'me', 'me-heading']);
const isRouteLayer = (id: string) => /^(route-|toll-|trip-)/.test(id) || id === 'contour-labels';
export const isOwnLayer = (id: string): boolean => UNDER_ROADS.has(id) || TOP.has(id) || isRouteLayer(id);

/** Minimal style the map starts with, so terrain, the route and the planner never wait for the basemap. */
export function startupStyle(theme: Theme): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {},
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': PALETTES[theme].background } }],
  };
}

const firstIndex = (layers: LayerSpecification[], test: (l: LayerSpecification) => boolean) => {
  const i = layers.findIndex(test);
  return i < 0 ? layers.length : i;
};

/**
 * Basemap swap (MapLibre `setStyle(..., { transformStyle })`): keep the app's sources, layers, terrain and sky,
 * and slot the app's layers into the new basemap — terrain shading under the roads, the route under the labels
 * and shields, live position on top. Pure; the order of `prev` layers within each group is kept.
 */
export function mergeStyle(prev: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
  if (!prev) return next;
  const own = prev.layers.filter((l) => isOwnLayer(l.id));
  const base = next.layers.filter((l) => !isOwnLayer(l.id));
  const sources: Record<string, SourceSpecification> = { ...next.sources };
  for (const l of own) {
    const src = 'source' in l ? l.source : undefined;
    if (typeof src === 'string' && prev.sources[src] && !sources[src]) sources[src] = prev.sources[src];
  }
  // sources referenced only by terrain (e.g. dem-terrain) must survive too
  for (const [id, s] of Object.entries(prev.sources)) if (/^dem-/.test(id) && !sources[id]) sources[id] = s;
  const layers = [...base];
  const insert = (group: LayerSpecification[], at: number) => layers.splice(at, 0, ...group);
  const under = own.filter((l) => UNDER_ROADS.has(l.id));
  const route = own.filter((l) => isRouteLayer(l.id));
  const top = own.filter((l) => TOP.has(l.id));
  insert(under, firstIndex(layers, (l) => /^(road|highway|transportation|tunnel|bridge)/.test(l.id) || l.type === 'symbol'));
  insert(route, firstIndex(layers, (l) => l.type === 'symbol' && !UNDER_ROADS.has(l.id)));
  insert(top, layers.length);
  const out: StyleSpecification = { ...next, sources, layers };
  if (prev.terrain) out.terrain = prev.terrain;
  if (prev.sky) out.sky = prev.sky;
  if (!out.glyphs) out.glyphs = prev.glyphs ?? GLYPHS;
  return out;
}

export interface Palette {
  background: string;
  fills: Record<string, string>;
  water: string;
  waterway: string;
  motorway: [fill: string, casing: string];
  major: [fill: string, casing: string];
  minor: [fill: string, casing: string];
  label: [text: string, halo: string];
  waterLabel: string;
  reliefOpacity: number;
  hillshade: [shadow: string, highlight: string];
  route: { line: string; casing: string; halo: string; alt: string; altCasing: string };
  toll: string;
}

/** Google Maps–inspired hierarchy: pale neutral land, muted parks, light-blue water, quiet roads, blue route. */
export const PALETTES: Record<Theme, Palette> = {
  light: {
    background: '#f2f1ed',
    fills: {
      park: '#cde6c3',
      landcover_wood: '#d3e8cb',
      landcover_grass: '#dfeed8',
      landcover_wetland: '#d6ead8',
      landuse_residential: '#ebeae6',
      landuse_hospital: '#f2e3e3',
      landuse_school: '#eeeadf',
      landuse_cemetery: '#dcead6',
      building: '#e2e1dd',
    },
    water: '#aad3f2',
    waterway: '#9ccbf0',
    motorway: ['#fbd88a', '#d9a441'],
    major: ['#ffffff', '#d3d1cb'],
    minor: ['#ffffff', '#dddbd5'],
    label: ['#3c4043', '#ffffff'],
    waterLabel: '#3b6fa0',
    reliefOpacity: 0.25,
    hillshade: ['#473B24', '#ffffff'],
    route: { line: '#1a73e8', casing: '#0b3d91', halo: '#ffffff', alt: '#8a9bb0', altCasing: '#ffffff' },
    toll: '#f29900',
  },
  dark: {
    background: '#1f2630',
    fills: {
      park: '#1f3328',
      landcover_wood: '#20352a',
      landcover_grass: '#233529',
      landcover_wetland: '#203330',
      landuse_residential: '#232b35',
      landuse_hospital: '#2b2a33',
      landuse_school: '#2a2d33',
      landuse_cemetery: '#22312a',
      building: '#2a323c',
    },
    water: '#123150',
    waterway: '#1d4268',
    motorway: ['#a07b3c', '#4a3816'],
    major: ['#4b5663', '#1a2027'],
    minor: ['#3a434e', '#1d232b'],
    label: ['#dfe5ec', '#11161c'],
    waterLabel: '#86aed8',
    reliefOpacity: 0,
    hillshade: ['#000000', '#3d4a5a'],
    route: { line: '#5aa2ff', casing: '#0a1f3d', halo: '#0e1621', alt: '#6f7f93', altCasing: '#11161c' },
    toll: '#ffb74d',
  },
};

/** Paint overrides for one basemap layer, or null when the palette leaves it alone. */
export function paletteFor(layer: Pick<LayerSpecification, 'id' | 'type'>, theme: Theme): Record<string, unknown> | null {
  const p = PALETTES[theme];
  const { id, type } = layer;
  if (isOwnLayer(id)) return null;
  if (type === 'background') return { 'background-color': p.background };
  if (type === 'raster' && id === 'natural_earth') return { 'raster-opacity': p.reliefOpacity };
  if (type === 'fill') {
    if (id === 'water') return { 'fill-color': p.water };
    if (p.fills[id]) return { 'fill-color': p.fills[id] };
    return null;
  }
  if (type === 'line') {
    if (id.startsWith('waterway')) return { 'line-color': p.waterway };
    if (!/^(road|tunnel|bridge)_/.test(id) || /rail|path|pedestrian|aeroway/.test(id)) return null;
    const casing = id.endsWith('casing');
    const [fill, edge] = /motorway/.test(id) ? p.motorway : /trunk|primary/.test(id) ? p.major : p.minor;
    return { 'line-color': casing ? edge : fill };
  }
  if (type === 'symbol') {
    if (/shield/.test(id) || /^poi|one_way/.test(id)) return null;
    const water = /^water/.test(id);
    return {
      'text-color': water ? p.waterLabel : p.label[0],
      'text-halo-color': p.label[1],
      'text-halo-width': 1.5,
    };
  }
  return null;
}

/** Apply the palette to a style document before it is set (no flash of the original colours). */
export function paletteStyle(style: StyleSpecification, theme: Theme): StyleSpecification {
  return {
    ...style,
    layers: style.layers.map((l) => {
      const over = paletteFor(l, theme);
      if (!over) return l;
      const paint = { ...('paint' in l ? (l.paint as Record<string, unknown> | undefined) : undefined), ...over };
      return { ...l, paint } as LayerSpecification;
    }),
  };
}

/** Re-colour a live map (theme switch). */
export function applyPalette(map: MlMap, theme: Theme): void {
  for (const layer of map.getStyle().layers ?? []) {
    const over = paletteFor(layer, theme);
    if (!over) continue;
    for (const [k, v] of Object.entries(over)) {
      try {
        map.setPaintProperty(layer.id, k as PaintKey, v as PaintValue);
      } catch {
        /* property not valid for this layer */
      }
    }
  }
  const p = PALETTES[theme];
  if (map.getLayer('hillshade')) {
    map.setPaintProperty('hillshade', 'hillshade-shadow-color', p.hillshade[0]);
    map.setPaintProperty('hillshade', 'hillshade-highlight-color', p.hillshade[1]);
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
