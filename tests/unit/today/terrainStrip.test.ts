// @vitest-environment jsdom
// Today's terrain strip: the profile thinned and scaled into the view box, and the truck placed on it. Made-up roads.
import { describe, expect, it } from 'vitest';
import { createTerrainStrip, terrainPaths } from '../../../src/today/terrainStrip';

const O = { width: 1000, height: 100, padTop: 10, maxPoints: 4 };

describe('terrainPaths', () => {
  it('scales distance across the width and elevation up from the bottom', () => {
    const p = terrainPaths([{ d: 0, e: 1000 }, { d: 500, e: 1500 }, { d: 1000, e: 1000 }], O)!;
    expect(p.line).toBe('M0.0 100.0 L500.0 10.0 L1000.0 100.0');
    expect(p.area).toBe(`${p.line} L1000 100 L0 100 Z`);
    expect(p.lengthM).toBe(1000);
    expect(p.yAt(250)).toBeCloseTo(55);
    expect(p.yAt(-50)).toBeCloseTo(100); // before the start: the start
  });
  it('keeps the highest point of each bucket, and always the last point', () => {
    const pts = Array.from({ length: 10 }, (_, i) => ({ d: i * 100, e: i === 3 ? 900 : 500 }));
    const p = terrainPaths(pts, O)!;
    expect(p.line.split(' L').length).toBe(4); // 10 points in buckets of 3
    expect(p.line).toContain('L333.3 10.0'); // the peak (300 of 900 m) survived the thinning
    expect(p.line.endsWith('L1000.0 100.0')).toBe(true);
  });
  it('a flat road is drawn in the middle, not as a wall; nothing to draw without two points', () => {
    const p = terrainPaths([{ d: 0, e: 300 }, { d: 10, e: 300 }], O)!;
    expect(p.line).toBe('M0.0 55.0 L1000.0 55.0');
    expect(terrainPaths([{ d: 0, e: 1 }], O)).toBeNull();
    expect(terrainPaths([{ d: 5, e: 1 }, { d: 5, e: 2 }], O)).toBeNull();
  });
});

describe('createTerrainStrip', () => {
  const road = [{ d: 0, e: 1000 }, { d: 500, e: 1500 }, { d: 1000, e: 1000 }];
  it('hidden without a route; the dot and the driven part follow the truck', () => {
    const s = createTerrainStrip();
    expect(s.el.hidden).toBe(true);
    s.setRoute(road);
    expect(s.el.hidden).toBe(false);
    const dot = s.el.querySelector<HTMLElement>('.td-terrain-dot')!;
    expect(dot.hidden).toBe(true);
    s.setAlong(250);
    expect(dot.hidden).toBe(false);
    expect(dot.style.left).toBe('25%');
    expect(s.el.querySelector('clipPath rect')!.getAttribute('width')).toBe('250.0');
    s.setAlong(null);
    expect(dot.hidden).toBe(true);
    s.setRoute(null);
    expect(s.el.hidden).toBe(true);
  });
});
