// Part 13: which recorded stop served a pickup or delivery. The cases come from the owner's audit (made-up places and
// times): a shipper found only by its city, 7–16 km from the stop just before the window; a receiver's street whose
// nearest stop is the night's parking 13 h later while the truck unloaded a few km away in the window; a late truck.
import { describe, expect, it } from 'vitest';
import { linkLoads, type LoadPlace, type LoadPlaces } from '../../../src/trip/loadLink';
import type { Stop } from '../../../src/trip/types';

const H = 3_600_000;
const T0 = Date.parse('2026-12-08T14:00:00Z');
const KM_LNG = 1 / (111.32 * Math.cos((40 * Math.PI) / 180)); // degrees of longitude per km at 40° N
const stop = (km: number, fromH: number, toH: number): Stop => ({
  startTs: T0 + fromH * H, endTs: T0 + toH * H, lng: -80 + km * KM_LNG, lat: 40, kind: 'unknown', engine: 'on', engineSource: 'heuristic',
  engineSpans: [], onS: (toH - fromH) * 3600, offS: 0, unknownS: 0,
});
const place = (precision: LoadPlace['precision']): LoadPlace => ({ at: [-80, 40], precision, fromTs: T0, toTs: T0 + 2 * H, label: 'Somewhere', tz: null });
const loadAt = (p: LoadPlace): LoadPlaces => ({ loadId: 'A', loadNo: null, pickup: p, delivery: { ...p, at: null } });
const picked = (stops: Stop[], p: LoadPlace): number => linkLoads(stops, [loadAt(p)]).stops.findIndex((s) => s.kind === 'pickup');

describe('a load\'s stop', () => {
  it('found only by its city: the stop 12 km off, 1.4 h before the window', () => {
    expect(picked([stop(12, -3, -1.4)], place('city'))).toBe(0);
    expect(picked([stop(12, -3, -1.4)], place('street'))).toBe(-1); // a street address is not that far off
  });
  it('a stop in the window a few km away beats the night\'s parking right at the address 13 h later', () => {
    expect(picked([stop(0.2, 15, 25), stop(5, 0.5, 2)], place('street'))).toBe(1);
  });
  it('in time, the nearer of two stops; a short stop is passed over', () => {
    expect(picked([stop(6, 0, 1), stop(1, 0.5, 1.5), stop(0.5, 0.2, 0.3)], place('street'))).toBe(1);
  });
  it('a late truck: no stop near the window, the one at the address 10 h later', () => {
    expect(picked([stop(0.5, 12, 14)], place('street'))).toBe(0);
    expect(picked([stop(5, 12, 14)], place('street'))).toBe(-1);
  });
  it('a stop of a fill-up is never a pickup', () => {
    expect(picked([{ ...stop(1, 0, 1), kind: 'fuel' }], place('street'))).toBe(-1);
  });
});

describe('drop and hook (owner, 2026-12-14): empty trailer dropped in the evening, the night at a truck stop, back to hook', () => {
  // the appointment is T0 (one time); the truck stop is 2 km down the road
  const at4 = { ...place('street'), toTs: T0 };
  const drop = stop(0.1, -9.25, -8.85);
  it('tonight: the drop at the address, not the truck stop nearer in time', () => {
    expect(picked([drop, stop(2, -8.5, -8)], at4)).toBe(0);
  });
  it('the morning: the hook at the address, not the night at the truck stop that ended nearer the appointment', () => {
    expect(picked([drop, stop(2, -8.5, -0.3), stop(0.1, 0.5, 1)], at4)).toBe(2);
  });
  it('a shipper found only by its city: time decides, as before', () => {
    expect(picked([stop(0.1, -9.25, -8.85), stop(2, -8.5, -0.3)], { ...place('city'), toTs: T0 })).toBe(1);
  });
});

