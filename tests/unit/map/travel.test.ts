import { describe, expect, it } from 'vitest';
import { followOffsetY, travelHeading } from '../../../src/map/travel';

describe('where the follow camera puts the truck', () => {
  const none = { top: 0, bottom: 0, left: 0, right: 0 };
  it('is a share of the visible map below its centre, so it stays above a phone\'s bottom sheet', () => {
    // phone: 788 px map, the stops card over the top 128 px, the Live sheet over the bottom 355 px
    const pad = { top: 128, bottom: 355, left: 0, right: 0 };
    const off = followOffsetY(788, pad, 0.25);
    expect(off).toBe(76); // 25 % of the 305 px you can see
    const centre = pad.top + (788 - pad.top - pad.bottom) / 2;
    const truckY = centre + off;
    expect(truckY).toBeLessThan(788 - pad.bottom); // above the sheet (25 % of the whole map put it at 477 > 433)
    expect(truckY).toBeGreaterThan(centre);
  });
  it('is unchanged where nothing covers the map (a desktop): 25 % of its height', () => {
    expect(followOffsetY(806, none, 0.25)).toBe(202);
  });
  it('is 0 when nothing of the map is visible', () => {
    expect(followOffsetY(400, { ...none, top: 200, bottom: 250 }, 0.25)).toBe(0);
    expect(followOffsetY(0, none, 0.25)).toBe(0);
  });
});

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
