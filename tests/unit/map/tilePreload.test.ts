import { describe, expect, it } from 'vitest';
import { PRELOAD, TERRARIUM_URL } from '../../../src/config';
import { preloadUrls, tileAt, tilesAround, tileUrl } from '../../../src/map/tilePreload';

describe('tileAt', () => {
  it('finds the XYZ tile under a point', () => {
    expect(tileAt(0, 0, 1)).toEqual([1, 1]);
    expect(tileAt(-180, 85.0511, 3)).toEqual([0, 0]);
    expect(tileAt(-105.27, 40.01, 12)).toEqual([850, 1550]); // Boulder, CO
  });
});

describe('tilesAround', () => {
  it('returns the (2r+1)² tiles, the centre first and rings outward', () => {
    const t = tilesAround(-105.27, 40.01, 12, 2);
    expect(t).toHaveLength(25);
    expect(t[0]).toEqual([12, 850, 1550]);
    const ring = (x: number, y: number) => Math.max(Math.abs(x - 850), Math.abs(y - 1550));
    expect(t.slice(1, 9).every(([, x, y]) => ring(x, y) === 1)).toBe(true);
    expect(new Set(t.map((v) => v.join('/'))).size).toBe(25);
  });
  it('wraps across the antimeridian and stops at the poles', () => {
    const t = tilesAround(179.99, 85, 3, 1);
    expect(t.every(([, x, y]) => x >= 0 && x < 8 && y >= 0 && y < 8)).toBe(true);
    expect(t.some(([, x]) => x === 0)).toBe(true);
    expect(t).toHaveLength(6); // the row above the top is off the map
  });
});

describe('preloadUrls', () => {
  const tpl = 'https://img/{z}/{y}/{x}';
  it('fills the template in its own order', () => expect(tileUrl(tpl, [5, 3, 9])).toBe('https://img/5/9/3'));
  it('photos at the drawn zoom and coarser levels, plus terrain; nearest tiles of every level first', () => {
    const urls = preloadUrls(-105.27, 40.01, 13.6, tpl); // drawn from z15
    const side = 2 * PRELOAD.imageryRadius + 1;
    const dem = 2 * PRELOAD.demRadius + 1;
    expect(urls).toHaveLength(PRELOAD.imageryLevels * side * side + dem * dem);
    expect(urls.slice(0, 4)).toEqual([
      tileUrl(tpl, [15, ...tileAt(-105.27, 40.01, 15)]),
      tileUrl(tpl, [14, ...tileAt(-105.27, 40.01, 14)]),
      tileUrl(tpl, [13, ...tileAt(-105.27, 40.01, 13)]),
      tileUrl(TERRARIUM_URL, [14, ...tileAt(-105.27, 40.01, 14)]),
    ]);
  });
  it('never asks past the sources\' last zoom', () => {
    const urls = preloadUrls(-105.27, 40.01, 19, tpl);
    expect(urls.some((u) => u.startsWith('https://img/17/'))).toBe(false);
    expect(urls[0]?.startsWith('https://img/16/')).toBe(true);
    expect(urls.some((u) => u.includes('/terrarium/15/'))).toBe(true);
  });
});
