import { readFileSync } from 'node:fs';
import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { leanStyle } from '../../../src/map/style';

// the OpenFreeMap "liberty" style the app loads (saved copy)
const liberty = JSON.parse(readFileSync('tests/fixtures/liberty-style.json', 'utf8')) as StyleSpecification;
const ids = (s: StyleSpecification) => s.layers.map((l) => l.id);

describe('leanStyle', () => {
  const out = leanStyle(liberty);

  it('drops what a truck route does not need', () => {
    const gone = ['natural_earth', 'building', 'building-3d', 'poi_r1', 'poi_r7', 'poi_r20', 'poi_transit', 'aeroway_fill',
      'aeroway_runway', 'aeroway_taxiway', 'airport', 'landuse_pitch', 'landuse_track', 'landuse_cemetery', 'landuse_hospital',
      'landuse_school', 'road_area_pattern', 'highway-name-path', 'road_path_pedestrian', 'tunnel_path_pedestrian',
      'bridge_path_pedestrian', 'bridge_path_pedestrian_casing', 'road_transit_rail', 'road_transit_rail_hatching',
      'tunnel_transit_rail', 'bridge_transit_rail_hatching'];
    for (const id of gone) {
      expect(ids(liberty), id).toContain(id);
      expect(ids(out), id).not.toContain(id);
    }
    expect(out.sources.ne2_shaded).toBeUndefined(); // its only layer went
  });

  it('keeps roads, names, shields, borders, water, parks, woods and places, in their order', () => {
    const kept = ['background', 'park', 'landcover_wood', 'water', 'waterway_river', 'road_motorway', 'road_motorway_casing',
      'road_major_rail', 'bridge_motorway', 'tunnel_motorway', 'boundary_2', 'highway-name-major', 'highway-shield-us-interstate',
      'road_shield_us', 'water_name_line_label', 'label_city', 'label_state'];
    for (const id of kept) expect(ids(out), id).toContain(id);
    expect(ids(out)).toEqual(ids(liberty).filter((id) => ids(out).includes(id)));
    expect(out.sources.openmaptiles).toEqual(liberty.sources.openmaptiles);
    expect(out.layers.length).toBeLessThan(liberty.layers.length);
  });

  it('passes an unknown style through unchanged', () => {
    const other: StyleSpecification = {
      version: 8,
      sources: { v: { type: 'vector', url: 'x' } },
      layers: [{ id: 'bg', type: 'background' }, { id: 'roads', type: 'line', source: 'v', 'source-layer': 'r' }],
    };
    expect(leanStyle(other)).toBe(other);
  });
});
