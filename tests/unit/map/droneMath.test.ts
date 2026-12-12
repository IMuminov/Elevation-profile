import { describe, expect, it } from 'vitest';
import {
  advanceBearing, angleDelta, easeAngle, easeFactor, easeLngLat, followBearing, helixPitch, helixZoomOffset, needsLive,
  travelHeading, travelPoint,
} from '../../../src/map/droneMath';

describe('drone camera maths', () => {
  it('circles once per turn time and wraps at 360°', () => {
    expect(advanceBearing(0, 15, 60)).toBeCloseTo(90);
    expect(advanceBearing(350, 5, 60)).toBeCloseTo(20);
    let b = 10;
    for (let i = 0; i < 600; i++) b = advanceBearing(b, 0.1, 60);
    expect(b).toBeCloseTo(10, 6);
  });
  it('turns the short way round', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
    expect(easeAngle(350, 10, 0.5)).toBeCloseTo(0);
    expect(easeAngle(10, 350, 1)).toBeCloseTo(350);
  });
  it('places the following views around the direction of travel', () => {
    expect(followBearing('behind', 30)).toBe(30);
    expect(followBearing('side', 300)).toBe(30);
    expect(followBearing('front', 270)).toBe(90);
    expect(needsLive('orbit')).toBe(false);
    expect(needsLive('helix')).toBe(false);
    expect(needsLive('side')).toBe(true);
  });
  it('helix swings between its tilts and rises and drops around the start height', () => {
    const range = [50, 85] as const;
    expect(helixPitch(0, 60, range)).toBeCloseTo(50);
    expect(helixPitch(45, 60, range)).toBeCloseTo(85); // half of the 90 s swing
    const ps = Array.from({ length: 200 }, (_, i) => helixPitch(i, 60, range));
    expect(Math.min(...ps)).toBeGreaterThanOrEqual(50 - 1e-9);
    expect(Math.max(...ps)).toBeLessThanOrEqual(85 + 1e-9);
    expect(helixZoomOffset(0, 60, 0.6)).toBeCloseTo(0);
    const zs = Array.from({ length: 300 }, (_, i) => helixZoomOffset(i, 60, 0.6));
    expect(Math.min(...zs)).toBeCloseTo(-0.6, 2);
    expect(Math.max(...zs)).toBeCloseTo(0.6, 2);
  });
  it('eases by time, not by frame count', () => {
    expect(easeFactor(0, 0.6)).toBe(0);
    expect(easeFactor(0.6, 0.6)).toBeCloseTo(1 - Math.exp(-1));
    expect(easeFactor(1, 0)).toBe(1);
    // ten 0.1 s steps land where one 1 s step does
    let a = 0;
    for (let i = 0; i < 10; i++) a += (1 - a) * easeFactor(0.1, 0.6);
    expect(a).toBeCloseTo(easeFactor(1, 0.6), 10);
    expect(easeLngLat([0, 0], [10, 20], 0.5)).toEqual([5, 10]);
  });
  it('finds where the driver is and which way they go', () => {
    const pts = [{ lng: 0, lat: 0 }, { lng: 0, lat: 1 }, { lng: 1, lat: 1 }];
    const base = { profile: { points: pts } };
    expect(travelPoint({ ...base, position: null, progress: null })).toBeNull();
    expect(travelPoint({ ...base, position: { lngLat: [5, 5], heading: null }, progress: { snapped: [0, 0.5], offRoute: false, segmentIndex: 0 } })).toEqual([0, 0.5]);
    expect(travelPoint({ ...base, position: { lngLat: [5, 5], heading: null }, progress: { snapped: [0, 0.5], offRoute: true, segmentIndex: 0 } })).toEqual([5, 5]);
    expect(travelHeading({ ...base, position: { lngLat: [0, 0], heading: 123 }, progress: null })).toBe(123);
    expect(travelHeading({ ...base, position: { lngLat: [0, 0], heading: null }, progress: { snapped: [0, 0.5], offRoute: false, segmentIndex: 0 } })).toBeCloseTo(0);
    expect(travelHeading({ ...base, position: { lngLat: [0, 1], heading: null }, progress: { snapped: [0.5, 1], offRoute: false, segmentIndex: 1 } })).toBeCloseTo(90, 0);
    expect(travelHeading({ ...base, position: null, progress: null })).toBeNull();
  });
});
