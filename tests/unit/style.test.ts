import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { mergeStyle, paletteFor, paletteStyle, startupStyle } from '../../src/map/style';

const layer = (id: string, type: string, source?: string) => ({ id, type, ...(source ? { source } : {}) }) as LayerSpecification;

describe('mergeStyle (basemap swap keeps app layers)', () => {
  const prev: StyleSpecification = {
    ...startupStyle('light'),
    sources: {
      'dem-terrain': { type: 'raster-dem', tiles: ['x'] },
      'dem-hillshade': { type: 'raster-dem', tiles: ['x'] },
      route: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      'me-accuracy': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      layer('bg', 'background'),
      layer('hillshade', 'hillshade', 'dem-hillshade'),
      layer('route-casing', 'line', 'route'),
      layer('route-line', 'line', 'route'),
      layer('me-accuracy', 'circle', 'me-accuracy'),
    ],
    terrain: { source: 'dem-terrain', exaggeration: 3 },
  };
  const next: StyleSpecification = {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'x' } },
    layers: [
      layer('background', 'background'),
      layer('water', 'fill', 'openmaptiles'),
      layer('road_motorway', 'line', 'openmaptiles'),
      layer('label_city', 'symbol', 'openmaptiles'),
    ],
  };

  it('orders terrain under roads, route under labels, live position on top', () => {
    const out = mergeStyle(prev, next);
    expect(out.layers.map((l) => l.id)).toEqual([
      'background',
      'water',
      'hillshade',
      'road_motorway',
      'route-casing',
      'route-line',
      'label_city',
      'me-accuracy',
    ]);
  });
  it('keeps the app sources, terrain and glyphs; drops the start-up background', () => {
    const out = mergeStyle(prev, next);
    expect(Object.keys(out.sources).sort()).toEqual(['dem-hillshade', 'dem-terrain', 'me-accuracy', 'openmaptiles', 'route']);
    expect(out.terrain).toEqual({ source: 'dem-terrain', exaggeration: 3 });
    expect(out.glyphs).toBeDefined();
    expect(out.layers.some((l) => l.id === 'bg')).toBe(false);
  });
  it('returns the next style untouched when there is no previous style', () => {
    expect(mergeStyle(undefined, next)).toBe(next);
  });
});

describe('palette', () => {
  it('colours land, water, roads and labels; leaves shields and app layers alone', () => {
    expect(paletteFor(layer('water', 'fill'), 'light')).toEqual({ 'fill-color': '#aad3f2' });
    expect(paletteFor(layer('road_motorway_casing', 'line'), 'light')).toEqual({ 'line-color': '#d9a441' });
    expect(paletteFor(layer('highway-shield-us-interstate', 'symbol'), 'light')).toBeNull();
    expect(paletteFor(layer('route-line', 'line'), 'light')).toBeNull();
    expect(paletteFor(layer('label_city', 'symbol'), 'dark')).toMatchObject({ 'text-halo-color': '#11161c' });
  });
  it('night mode uses its own colours', () => {
    expect(paletteFor(layer('background', 'background'), 'dark')).not.toEqual(paletteFor(layer('background', 'background'), 'light'));
  });
  it('paletteStyle merges over existing paint', () => {
    const s = paletteStyle(
      { version: 8, sources: {}, layers: [{ id: 'water', type: 'fill', source: 'x', paint: { 'fill-opacity': 0.5 } } as LayerSpecification] },
      'light',
    );
    expect((s.layers[0] as { paint: Record<string, unknown> }).paint).toEqual({ 'fill-opacity': 0.5, 'fill-color': '#aad3f2' });
  });
});
