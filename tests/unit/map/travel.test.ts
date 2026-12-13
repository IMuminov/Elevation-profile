import { describe, expect, it } from 'vitest';
import { travelHeading } from '../../../src/map/travel';

describe('direction of travel', () => {
  it('is the GPS heading, else the route direction where the driver is', () => {
    const pts = [{ lng: 0, lat: 0 }, { lng: 0, lat: 1 }, { lng: 1, lat: 1 }];
    const base = { profile: { points: pts } };
    expect(travelHeading({ ...base, position: { lngLat: [0, 0], heading: 123 }, progress: null })).toBe(123);
    expect(travelHeading({ ...base, position: { lngLat: [0, 0], heading: null }, progress: { snapped: [0, 0.5], offRoute: false, segmentIndex: 0 } })).toBeCloseTo(0);
    expect(travelHeading({ ...base, position: { lngLat: [0, 1], heading: null }, progress: { snapped: [0.5, 1], offRoute: false, segmentIndex: 1 } })).toBeCloseTo(90, 0);
    expect(travelHeading({ ...base, position: null, progress: null })).toBeNull();
  });
});
