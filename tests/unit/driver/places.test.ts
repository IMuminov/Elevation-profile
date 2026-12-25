// Stops, quick stops, the shipper and receiver, and sunrise: made-up tracks.
import { describe, expect, it } from 'vitest';
import { eligibility, OVERLAP_NOTE } from '../../../src/driver/eligible';
import { facilityOf, figuresFor, gateCrawlS, learnFacility } from '../../../src/driver/facility';
import { quickStops } from '../../../src/driver/halts';
import { placeStop, type PlaceContext } from '../../../src/driver/places';
import { isDay, sunElevation } from '../../../src/driver/sun';
import type { FacilityMoments } from '../../../src/driver/types';
import type { LngLat } from '../../../src/types';
import { H, load, loadStop, MIN, row, stop, T0, track, trip } from './kit';

const at = (ts: number) => ({ ts, src: 'gps' as const });
const end = T0 + 100 * H;

describe('quick stops', () => {
  const road = track([[5, 60], [2, 0], [5, 60]]);
  it('finds a halt taken straight off highway speed and back', () => {
    const q = quickStops(road, [], T0, end, []);
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ lengthS: 120, startTs: T0 + 5 * MIN });
  });
  it('does not count a slow exit, a pin, or a short wait', () => {
    expect(quickStops(track([[5, 60], [2, 20], [2, 0], [2, 20], [5, 60]]), [], T0, end, [])).toHaveLength(0);
    expect(quickStops(road, [], T0, end, [{ at: [road[5]!.lng, 39], radiusM: 300 }])).toHaveLength(0);
    expect(quickStops(track([[5, 60], [1, 60, 20], [5, 60]]), [], T0, end, [])).toHaveLength(0);
  });
  it('tests a recorded stop the same way', () => {
    const s = track([[5, 60]]), after = track([[5, 60]], T0 + 12 * MIN);
    const stopped = stop(T0 + 5 * MIN, T0 + 12 * MIN);
    // the recorder paused: a hole where the truck stood, longer than the edge time only on the far side
    expect(quickStops([...s, ...after], [stopped], T0, end, [])).toHaveLength(1);
  });
});

describe('placeStop', () => {
  const ctx: PlaceContext = {
    pins: [{ at: [-95, 39], role: 'shipper' }], quick: [], weather: 'mild', raw: new Map(),
    truckStops: [{ ref: '1', brand: 'pilot', name: 'Test Stop', lngLat: [-90, 39], street: '', city: '', state: '' }],
  };
  const far: LngLat = [-80, 39];
  const place = (s: ReturnType<typeof stop>, c = ctx) => placeStop(s, c).place;
  it('goes through the places in order', () => {
    expect(place(stop(0, H, { lng: -95 }))).toBe('shipper');
    expect(place(stop(0, H, { lng: far[0], fillupId: 'f' }))).toBe('fuel');
    expect(place(stop(0, 7 * H, { lng: far[0] }))).toBe('longRest');
    expect(place(stop(0, 5 * MIN, { lng: far[0] }), { ...ctx, quick: [{ startTs: 0, endTs: 5 * MIN, lengthS: 300, at: far }] })).toBe('quick');
    expect(place(stop(0, 5 * MIN, { lng: far[0] }))).toBe('traffic');
    expect(place(stop(0, H, { lng: far[0] }))).toBe('truckStop');
    expect(placeStop(stop(0, 5 * MIN), ctx)).toMatchObject({ place: 'truckStop', name: 'Test Stop' });
  });
  it('takes the engine only from the phone, as the day facts had it', () => {
    const spread = stop(0, H, { engineSource: 'hours', onS: 3600 });
    expect(placeStop(spread, ctx)).toMatchObject({ measuredS: 0, onS: 0 });
    const raw = new Map([[0, stop(0, H, { engineSource: 'sensor', onS: 900, offS: 2700 })]]);
    expect(placeStop(spread, { ...ctx, raw })).toMatchObject({ measuredS: 3600, onS: 900 });
  });
});

describe('shipper and receiver', () => {
  const l = load({ pickup: loadStop('03/02/2026 08:00', -95), delivery: loadStop('03/03/2026 08:00') });
  const appt = Date.parse('2026-03-02T14:00:00Z');
  const moments = (arrive: number, depart: number, over = {}) =>
    facilityOf(trip({ load: { ...l, ...over }, pickup: { arrive: at(arrive), depart: at(depart) } }), undefined, []);

  it('does not count an early arrival as service', () => {
    const [s] = moments(appt - 5 * H, appt + 2 * H);
    expect(s).toMatchObject({ serviceS: 2 * 3600, earlyByS: 5 * 3600 });
    expect(moments(appt - 3 * H, appt - H)[0]!.serviceS).toBe(-3600);
  });
  it('times leaving after the Picked up tap, from the pin', () => {
    const t = trip({ load: { ...l, pickedUpAt: new Date(appt + H).toISOString() }, pickup: { arrive: at(appt), depart: { ts: appt + H, src: 'button' } } });
    const [s] = facilityOf(t, { moments: { v: 1, pickupEndTs: appt + 2 * H }, settled: true, sharedStart: false }, []);
    expect(s).toMatchObject({ leftTs: appt + 2 * H, afterPickupS: 3600, serviceS: 2 * 3600 });
  });
  it('measures the slow line just before arriving', () => {
    const s = track([[5, 60], [8, 3], [5, 0]]);
    const arrived = s[13]!.t0;
    expect(gateCrawlS(s, [s[13]!.lng, 39], arrived)).toBe(8 * 60);
  });
  it('pulls a facility toward the overall figure', () => {
    const f = (loadId: string, lng: number, serviceS: number): FacilityMoments => ({
      role: 'shipper', loadId, at: [lng, 39], apptTs: 0, timed: true, arrivedTs: 0, leftTs: 0, gateCrawlS: null, serviceS, earlyByS: null, afterPickupS: null,
    });
    const visits = [f('a', -95, 1000), f('b', -95, 1000), f('c', -80, 4000), f('d', -70, 4000), f('e', -60, 4000)];
    const stats = learnFacility(visits.map((v) => row(v.loadId, { facility: [v] })), T0 + 10 * H);
    expect(stats.shipper.service).toMatchObject({ value: 4000, loads: 5 });
    expect(figuresFor(stats, 'shipper', [-95, 39]).service.value).toBe((2 * 1000 + 3 * 4000) / 5);
    expect(figuresFor(stats, 'shipper', [-70, 39]).service.value).toBe(4000);
    expect(stats.receiver.service).toEqual({ value: null, average: null, loads: 0 });
  });
});

describe('which trips count', () => {
  const good = trip({ status: 'closed', pickup: { arrive: null, depart: at(T0) }, delivery: { arrive: at(T0 + H), depart: null }, miles: { loaded: null, gps: 10, coverage: 0.9 } });
  it('gives a reason for each one left out', () => {
    expect(eligibility(good, null)).toMatchObject({ ok: true });
    for (const bad of [
      { ...good, status: 'loaded' as const }, { ...good, pickup: { arrive: null, depart: { ts: T0, src: 'board' as const } } },
      { ...good, miles: { ...good.miles, coverage: 0.5 } }, { ...good, notes: [{ level: 'warn' as const, text: OVERLAP_NOTE }] },
    ]) expect(eligibility(bad, null).ok).toBe(false);
    expect(eligibility(good, T0 + 2 * H).ok).toBe(false);
  });
});

describe('sun', () => {
  it('knows day from night', () => {
    const k: LngLat = [-95, 39];
    expect(isDay(Date.parse('2026-06-21T18:00:00Z'), k)).toBe(true);
    expect(isDay(Date.parse('2026-06-21T06:00:00Z'), k)).toBe(false);
    // sunrise in mid-latitudes: near the horizon at the March equinox, 6 h before solar noon
    expect(Math.abs(sunElevation(Date.parse('2026-03-20T12:27:00Z'), k))).toBeLessThan(2);
    expect(isDay(Date.parse('2026-12-21T12:00:00Z'), [-122, 48])).toBe(false);
  });
});
