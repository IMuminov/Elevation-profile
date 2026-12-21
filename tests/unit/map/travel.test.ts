import { describe, expect, it } from 'vitest';
import { angleDelta, blendFix, followOffsetY, mapOnScreen, sameFix, travelHeading, type VisualFix } from '../../../src/map/travel';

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

describe('the drawn truck between two fixes', () => {
  const a: VisualFix = { at: [-100, 40], heading: 350, off: false, accuracy: 5 };
  const b: VisualFix = { at: [-99.99, 40.01], heading: 10, off: false, accuracy: 8 };
  it('glides place and heading, and takes the rest from the new fix', () => {
    const m = blendFix(a, b, 0.5);
    expect(m.at[0]).toBeCloseTo(-99.995, 9);
    expect(m.at[1]).toBeCloseTo(40.005, 9);
    expect(m.heading).toBeCloseTo(0, 9); // the short way round through north, not back through south
    expect(m.accuracy).toBe(8);
  });
  it('is the start at 0 and the new fix at 1, and never overshoots', () => {
    expect(blendFix(a, b, 0).at).toEqual(a.at);
    expect(blendFix(a, b, 1).at).toEqual(b.at);
    expect(blendFix(a, b, 3).at).toEqual(b.at);
  });
  it('does not turn from or to an unknown heading', () => {
    expect(blendFix({ ...a, heading: -1 }, b, 0.5).heading).toBe(10);
    expect(blendFix(a, { ...b, heading: -1 }, 0.5).heading).toBe(-1);
  });
  it('turns the short way', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
  });
  it('knows when nothing changed', () => {
    expect(sameFix(null, a)).toBe(false);
    expect(sameFix({ ...a, at: [a.at[0], a.at[1]] }, a)).toBe(true);
    expect(sameFix(a, b)).toBe(false);
  });
});

describe('whether the map is on screen (nothing is drawn on a hidden map)', () => {
  it('is on the Map page with the app in front', () => {
    expect(mapOnScreen('map', false, true)).toBe(true);
    expect(mapOnScreen(undefined, false, true)).toBe(true);
  });
  it('is not on another page, under the full chart, or with the app in the background', () => {
    expect(mapOnScreen('today', false, true)).toBe(false);
    expect(mapOnScreen('map', true, true)).toBe(false);
    expect(mapOnScreen('map', false, false)).toBe(false);
  });
});
