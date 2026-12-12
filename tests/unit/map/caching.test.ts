import { describe, expect, it } from 'vitest';
import { BASEMAP_META_URL, BASEMAP_STYLE_URL, BASEMAP_TILE_URL } from '../../../src/config';

// Which OpenFreeMap requests the service worker keeps (versioned tiles, fonts, sprites) and which it asks the network for
// first (the style and the TileJSON, which name the current data version). Each URL matches exactly one rule.
const meta = [BASEMAP_STYLE_URL, 'https://tiles.openfreemap.org/styles/liberty/', 'https://tiles.openfreemap.org/planet'];
const tiles = [
  'https://tiles.openfreemap.org/planet/20261122_124456_pt/2/1/1.pbf',
  'https://tiles.openfreemap.org/natural_earth/ne2sr/3/1/3.png',
  'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Bold/0-255.pbf',
  'https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json',
  'https://tiles.openfreemap.org/sprites/ofm_f384/ofm@2x.png',
];

describe('basemap caching rules', () => {
  it.each(meta)('network first: %s', (url) => {
    expect(BASEMAP_META_URL.test(url)).toBe(true);
    expect(BASEMAP_TILE_URL.test(url)).toBe(false);
  });
  it.each(tiles)('kept in the cache: %s', (url) => {
    expect(BASEMAP_TILE_URL.test(url)).toBe(true);
    expect(BASEMAP_META_URL.test(url)).toBe(false);
  });
  it('leaves other hosts alone', () => {
    const other = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/3/2/2.png';
    expect(BASEMAP_TILE_URL.test(other)).toBe(false);
    expect(BASEMAP_META_URL.test(other)).toBe(false);
  });
});
