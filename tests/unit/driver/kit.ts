// Made-up data for the driving-habit tests. The tightness limits here are invented for the tests only.
import type { Load, Stop as LoadStop } from '../../../src/loads/api';
import { pinKey } from '../../../src/loads/pin';
import type { BandLimits, Row, RowSpeed } from '../../../src/driver/types';
import type { FactSample } from '../../../src/work/dayFacts';
import type { Trip } from '../../../src/work/types';
import type { Stop } from '../../../src/trip/types';

export const LIMITS: BandLimits = { floor: 11, veryTight: 13, tight: 16, relaxed: 41, open: 57 };
export const T0 = Date.parse('2026-03-02T12:00:00Z');
export const MIN = 60_000, H = 3_600_000;
export const MPH = 0.44704;

export const loadStop = (when: string | null, lng?: number, lat = 39): LoadStop => {
  const s: LoadStop = { when, address: '1 Test Rd', zip: '00000', city: 'Testville', state: 'MO' };
  if (lng !== undefined) s.pin = { lng, lat, precision: 'house', for: pinKey(s) };
  return s;
};
export const load = (over: Partial<Load> = {}): Load => ({
  id: 'L1', loadNo: null, broker: null, pickup: loadStop('03/02/2026 08:00'), delivery: loadStop('03/03/2026 17:00'),
  miles: { deadhead: null, loaded: 1000, total: null }, rate: null, weight: null, equipment: null, commodity: null, ...over,
});

export const trip = (over: Partial<Trip> = {}): Trip => ({
  id: 'L1', load: load(), status: 'booked', pickup: { arrive: null, depart: null }, delivery: { arrive: null, depart: null },
  miles: { loaded: null, gps: null, coverage: null }, notes: [], ...over,
} as Trip);

/** Back-to-back minute samples: each entry is [minutes, mph, standing seconds in each]. */
export function track(parts: [number, number, number?][], from = T0, lng = -95, lat = 39): FactSample[] {
  const out: FactSample[] = [];
  let t = from, x = lng;
  for (const [minutes, mph, stand = mph === 0 ? 60 : 0] of parts) {
    for (let i = 0; i < minutes; i++) {
      const mv = 60 - stand, m = mph * MPH * mv;
      x += m / 86_500;
      out.push({ t0: t, t1: t + MIN, dt: 60, mv, m, d: m, lng: x, lat, v: m / 60 });
      t += MIN;
    }
  }
  return out;
}

export const stop = (startTs: number, endTs: number, over: Partial<Stop> = {}): Stop => ({
  startTs, endTs, lng: -90, lat: 39, kind: 'unknown', engine: 'unknown', engineSource: 'heuristic', engineSpans: [],
  onS: 0, offS: 0, unknownS: (endTs - startTs) / 1000, ...over,
});

const none = () => ({ distanceM: 0, movingS: 0 });
export const speed = (over: Partial<RowSpeed> = {}): RowSpeed => ({
  all: none(), context: { facility: none(), urban: none(), open: none() }, highway: none(), other: none(), grade: null,
  cruise: [], cruiseFlat: false, byState: {}, day: none(), night: none(), ...over,
});

export const row = (id: string, over: Partial<Row> = {}): Row => ({
  kind: 'trip', id, loadId: id, startTs: T0, endTs: T0 + 10 * H, legStartTs: T0, legEndTs: T0 + 10 * H, tz: null, band: null, heavy: null,
  recordedM: null, drivingS: 0, daySeconds: 0, nightSeconds: 0, fine: true, stops: [], quickStops: [], facility: [], speed: speed(), pace: [], rests: [], restFreeMaxS: 0, ...over,
});
