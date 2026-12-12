import { describe, expect, it } from 'vitest';
import { ATLAS_RAMP } from '../../../src/config';
import { atlasRamp, isRasterLook, isReliefLook, lookPaint } from '../../../src/map/lookPaint';
import { PALETTES } from '../../../src/map/style';
import { BASEMAPS } from '../../../src/state/store';

describe('lookPaint', () => {
  it('Map, Satellite and Topo keep the app\'s shading: one sun, theme colours, the app\'s tint', () => {
    for (const mode of ['map', 'satellite', 'topo'] as const) {
      const p = lookPaint(mode, 'light');
      expect(p.tint).toBe('app');
      expect(p.hillshade['hillshade-method']).toBe('standard');
      expect(p.hillshade['hillshade-shadow-color']).toBe(PALETTES.light.hillshade[0]);
    }
  });
  it('Shaded and Atlas light the ground from four directions, one colour per sun', () => {
    for (const mode of ['shaded', 'atlas'] as const) {
      const h = lookPaint(mode, 'light').hillshade;
      expect(h['hillshade-method']).toBe('multidirectional');
      expect(h['hillshade-illumination-direction']).toHaveLength(4);
      expect(h['hillshade-shadow-color']).toHaveLength(4);
      expect(h['hillshade-highlight-color']).toHaveLength(4);
    }
    expect(lookPaint('atlas', 'light').tint).toBe('atlas');
    expect(lookPaint('shaded', 'light').tint).toBe('app');
  });
  it('Swiss is a soft single shade', () => {
    const h = lookPaint('swiss', 'light').hillshade;
    expect(h['hillshade-method']).toBe('igor');
    expect(typeof h['hillshade-shadow-color']).toBe('string');
  });
  it('at night the relief looks shade in the theme\'s dark colours', () => {
    expect(lookPaint('shaded', 'dark').hillshade['hillshade-shadow-color']).toEqual(Array(4).fill(PALETTES.dark.hillshade[0]));
    expect(lookPaint('swiss', 'dark').hillshade['hillshade-highlight-color']).toBe(PALETTES.dark.hillshade[1]);
  });
});

describe('looks', () => {
  it('every look is exactly one of: the Map, a relief look, or a raster look', () => {
    for (const m of BASEMAPS) expect([m === 'map', isReliefLook(m), isRasterLook(m)].filter(Boolean)).toHaveLength(1);
  });
  it('the atlas ramp rises from green lowlands to white peaks', () => {
    const e = atlasRamp();
    expect(e.slice(0, 3)).toEqual(['interpolate', ['linear'], ['elevation']]);
    expect(e.length).toBe(3 + ATLAS_RAMP.length * 2);
    expect(ATLAS_RAMP.at(-1)?.[1]).toBe('#ffffff');
  });
});
