import { describe, expect, it } from 'vitest';
import { dropsOf, SKY_ICON, skyOf } from '../../../src/today/sky';

describe('skyOf', () => {
  it('reads the WMO codes', () => {
    expect(skyOf(0, true)).toBe('clear');
    expect(skyOf(1, false)).toBe('night');
    expect(skyOf(3, true)).toBe('cloudy');
    expect(skyOf(45, true)).toBe('fog');
    expect(skyOf(61, true)).toBe('rain');
    expect(skyOf(81, false)).toBe('rain');
    expect(skyOf(73, true)).toBe('snow');
    expect(skyOf(86, true)).toBe('snow');
    expect(skyOf(95, true)).toBe('storm');
    expect(skyOf(null, true)).toBe('cloudy');
  });
});

describe('dropsOf', () => {
  it('snow is round dots, rain short slanted lines, a dry sky nothing; all inside the card', () => {
    expect(dropsOf('clear')).toEqual([]);
    expect(dropsOf('cloudy')).toEqual([]);
    const snow = dropsOf('snow'), rain = dropsOf('rain');
    expect(snow).toHaveLength(44);
    expect(snow.every((d) => d.y1 === d.y2 && d.w >= 3 && d.x1 >= 0 && d.x1 <= 171)).toBe(true);
    expect(rain.every((d) => d.y2 === d.y1 + 13 && d.x2 === d.x1 - 5)).toBe(true);
    expect(dropsOf('storm')).toEqual(rain);
  });
  it('every sky has its icon', () => {
    for (const k of ['clear', 'night', 'cloudy', 'fog', 'rain', 'snow', 'storm'] as const) expect(SKY_ICON[k]).toMatch(/^M/);
  });
});
