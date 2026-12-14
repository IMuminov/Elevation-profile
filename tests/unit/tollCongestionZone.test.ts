import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGeofence, parseSchedule, ratesFor } from '../../scripts/tolls/ops/congestion-relief-zone.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { checkTollFree, matchTolls } from '../../src/tolls/match';
import type { Facility, TollOptions } from '../../src/tolls/types';
import { pointInRing, traceZone, zoneState } from '../../src/tolls/zone';
import type { LngLat, Route } from '../../src/types';
import { cumulativeDistances } from '../../src/util/geo';
import { allFacilities } from './tollData';

// NYC Congestion Relief Zone (Part T1-D5, inventory addition X-1). Schedule: "TBTA Central Business District (CBD)
// Charges", https://www.mta.info/document/138931, read 2026-12-14 (`pdftotext -layout` in the fixture file).
const PAGES = readFileSync('tests/fixtures/crz-schedule.txt', 'utf8').split('\f');

describe('CBD schedule parser', () => {
  it('reads the truck classes of all three phases, E-ZPass and other fare media', () => {
    const t = parseSchedule(PAGES) as Record<number, Record<string, number[]>>;
    expect(t[3]).toEqual({
      peak: [2160, 2880, 3600],
      overnight: [540, 720, 900],
      creditNj: [1200, 1600, 2000],
      creditMta: [600, 800, 1000],
      mailPeak: [3240, 4320, 5400],
      mailOvernight: [810, 1080, 1350],
    });
    expect(t[2]!.peak).toEqual([1440, 1920, 2400]);
    expect(t[2]!.creditNj).toEqual([720, 960, 1200]);
    expect(t[2]!.mailOvernight).toEqual([540, 720, 900]);
  });
  it('2 axles are single-unit trucks, 3 or more multi-unit', () => {
    const t = parseSchedule(PAGES);
    expect(ratesFor(t, 'peak', 0)).toEqual([1440, 2160, 2160, 2160, 2160, 2160]);
  });
  it('fails loudly when a page, a class row or the phase columns change', () => {
    expect(() => parseSchedule([PAGES[0]!])).toThrow(/page is missing/);
    expect(() => parseSchedule(PAGES.map((p) => p.replace('2028-2030', '2028-2032')))).toThrow(/phase columns/);
    expect(() => parseSchedule(PAGES.map((p) => p.replace('3 Multi-unit trucks', '3 Articulated trucks')))).toThrow(/class 3/);
    expect(() => parseSchedule(PAGES.map((p) => p.replace(/(Overnight period \(9pm-5am weekdays, 9pm-9am weekends\)\s+)\$5\.40/, '$1')))).toThrow(/overnight/);
  });
  it('reads the geofence polygons (GeoJSON objects or strings)', () => {
    const ring = [[-74, 40.7], [-73.99, 40.7], [-73.99, 40.71], [-74, 40.7]];
    expect(parseGeofence(JSON.stringify([{ polygon: { type: 'Polygon', coordinates: [ring] } }, { polygon: JSON.stringify({ type: 'Polygon', coordinates: [ring] }) }]))).toHaveLength(2);
    expect(() => parseGeofence('[]')).toThrow(/no polygons/);
    expect(() => parseGeofence(JSON.stringify([{ polygon: { type: 'Point', coordinates: [0, 0] } }]))).toThrow(/not a polygon/);
  });
});

// ---- the pure zone rule, on two squares 100 m apart (the gap stands for an excluded roadway) ----
const KX = 111_320 * Math.cos((40.7 * Math.PI) / 180);
const m = (x: number, y: number): LngLat => [-74 + x / KX, 40.7 + y / 111_320];
const square = (x0: number, x1: number): LngLat[] => [m(x0, 0), m(x1, 0), m(x1, 1000), m(x0, 1000), m(x0, 0)];
const POLYS = [square(0, 1000), square(1100, 2100)];
/** a straight route through the given points, sampled every 20 m */
function line(...pts: Array<[number, number]>): LngLat[] {
  const out: LngLat[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[i + 1]!;
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 20));
    for (let k = 0; k < n; k++) out.push(m(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n));
  }
  out.push(m(...pts[pts.length - 1]!));
  return out;
}
const trace = (c: LngLat[]) => traceZone(c, cumulativeDistances(c), POLYS);

describe('zone rule', () => {
  it('classifies inside, the gap between polygons and outside', () => {
    expect(pointInRing(m(500, 500), POLYS[0]!)).toBe(true);
    expect(zoneState(m(500, 500), POLYS)).toBe('in');
    expect(zoneState(m(1050, 500), POLYS)).toBe('near');
    expect(zoneState(m(500, 2000), POLYS)).toBe('out');
  });
  it('charges an entry from outside, once, where the route crosses into the polygon', () => {
    const t = trace(line([500, 2000], [500, 500]));
    expect(t.visits).toHaveLength(1);
    expect(Math.abs(t.visits[0]!.entry - 1000)).toBeLessThan(20);
    expect(t.visits[0]!.areaEnd).toBeNull();
  });
  it('does not charge a route that starts inside, even when it crosses the excluded roadway', () => {
    expect(trace(line([500, 500], [1600, 500], [1600, 900])).visits).toHaveLength(0);
  });
  it('does not charge a route that only uses the excluded roadway between the polygons', () => {
    expect(trace(line([1050, -1000], [1050, 2000])).visits).toHaveLength(0);
  });
  it('enters from the excluded roadway: charged; a brush with a polygon edge is not', () => {
    expect(trace(line([1050, -1000], [1050, 500], [1500, 500])).visits).toHaveLength(1);
    expect(trace(line([1050, -1000], [1050, 400], [1020, 410], [1050, 420], [1050, 2000])).visits).toHaveLength(0);
  });
  it('leaving the zone and coming back is a second entry (trucks have no daily cap)', () => {
    const t = trace(line([500, -500], [500, 500], [500, 1500], [700, 1500], [700, 500]));
    expect(t.visits).toHaveLength(2);
    expect(t.visits[0]!.areaEnd).not.toBeNull();
  });
});

// ---- the published facility ----
const facilities = allFacilities();
const crz = facilities.find((f) => f.id === 'nyc-congestion-relief-zone') as Facility;
const at = (iso: string, extra: Partial<TollOptions> = {}): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'NJ', departure: Date.parse(iso), ...extra });
const TUE_NOON = '2026-12-15T12:00:00-05:00';
const TUE_NIGHT = '2026-12-15T23:00:00-05:00';

describe('NYC Congestion Relief Zone facility', () => {
  it('is a verified zone for inventory addition X-1, with the official geofence', () => {
    expect(crz).toMatchObject({ kind: 'zone', status: 'verified', extraIds: ['X-1'] });
    expect(crz.zone!.polygons.length).toBe(7);
    // Times Square is in the zone; 72nd Street and Long Island City are not
    expect(zoneState([-73.9855, 40.758], crz.zone!.polygons)).toBe('in');
    expect(zoneState([-73.9819, 40.7783], crz.zone!.polygons)).toBe('out');
    expect(zoneState([-73.9485, 40.744], crz.zone!.polygons)).toBe('out');
  });
  it('every crossing-credit tunnel is a charge point on record', () => {
    const ids = new Set(facilities.flatMap((f) => (f.points ?? []).map((p) => p.id)));
    for (const c of crz.zone!.credits!) for (const id of [...c.entry, ...c.exit]) expect(ids.has(id)).toBe(true);
  });
});

const load = (file: string): Route => parseTrip((JSON.parse(readFileSync(file, 'utf8')) as { trip: TruckTrip }).trip) as Route;
const matchOn = (route: Route, o: TollOptions) => matchTolls({ coords: route.coordinates, runs: route.tollRuns!, facilities, options: o, duration: route.duration });
const zoneCharges = (r: ReturnType<typeof matchTolls>) => r.charges.filter((c) => c.kind === 'zone');

// Recorded 2026-12-14 from the public truck router (13 ft 6 in, 80,000 lb): Secaucus, NJ → West 34th Street at 10th
// Avenue. The router avoids the Lincoln Tunnel (13 ft) and enters Manhattan from the north: Broadway, then Columbus
// Avenue / Ninth Avenue across 60th Street, which the router flags as tolled.
describe('Secaucus → Midtown (recorded route, entry across 60th Street)', () => {
  const route = load('tests/fixtures/valhalla-crz.json');
  it('one entry, $21.60 peak with E-ZPass (no crossing credit), and the flagged streets are part of it', () => {
    const r = matchOn(route, at(TUE_NOON));
    const z = zoneCharges(r);
    expect(z).toHaveLength(1);
    expect(z[0]!.quote).toMatchObject({ amount: 21.6, status: 'verified' });
    expect(z[0]!.note).toBeUndefined();
    // Columbus Avenue is flagged by the router; it belongs to the zone charge (the NJ Turnpike Eastern Spur stretch in
    // New Jersey is a separate, pre-existing matter: see the QA notes)
    expect(r.charges.filter((c) => c.kind === 'unidentified' && c.names.includes('Columbus Avenue'))).toEqual([]);
    expect(r.charges.filter((c) => c.from > z[0]!.from - 5000 && c.kind !== 'zone')).toEqual([]);
  });
  it('time of entry, payment and later phases', () => {
    const departs = (iso: string, extra: Partial<TollOptions> = {}) => zoneCharges(matchOn(route, at(iso, extra)))[0]!.quote;
    // the route takes about 1.5 h: leaving at 2:30 a.m. it enters before 5 a.m. (overnight)
    expect(departs('2026-12-15T02:30:00-05:00')!.amount).toBe(5.4);
    expect(departs(TUE_NOON, { payment: 'plate' })!.amount).toBe(32.4);
    expect(departs(TUE_NIGHT, { payment: 'plate' })!.amount).toBe(8.1);
    expect(departs(TUE_NOON, { agency: 'PA' })!.amount).toBe(21.6); // any E-ZPass linked to the plate
    expect(departs(TUE_NOON, { axles: 2 })!.amount).toBe(14.4);
    // Saturday: the peak starts at 9 a.m.
    expect(departs('2026-12-19T05:30:00-05:00')!.amount).toBe(5.4);
    expect(departs('2028-03-07T12:00:00-05:00')).toMatchObject({ amount: 28.8, status: 'estimated' });
  });
});

// Recorded 2026-12-14 (tollPortAuthority.test.ts): Fort Lee → the Bronx through the Lincoln Tunnel, Dyer Avenue, 42nd
// Street and Tenth Avenue: the entry follows the tunnel, so the peak E-ZPass charge gets the $12 crossing credit.
describe('Lincoln Tunnel → Midtown (recorded route, crossing credit)', () => {
  const route = load('tests/fixtures/valhalla-lincoln.json');
  it('peak with E-ZPass: $21.60 − $12.00 credit', () => {
    const z = zoneCharges(matchOn(route, at(TUE_NOON)));
    expect(z).toHaveLength(1);
    expect(z[0]!.quote!.amount).toBe(9.6);
    expect(z[0]!.note).toMatch(/\$12\.00 crossing credit .*Lincoln or Holland/);
  });
  it('no credit overnight or by mail', () => {
    expect(zoneCharges(matchOn(route, at('2026-12-15T22:00:00-05:00')))[0]!.quote!.amount).toBe(5.4);
    expect(zoneCharges(matchOn(route, at(TUE_NOON, { payment: 'plate' })))[0]!.quote!.amount).toBe(32.4);
  });
});

describe('leaving through the Queens-Midtown Tunnel (synthetic route)', () => {
  // from Lexington Avenue at 65th Street (outside) into Midtown East, then Queens-bound through the tunnel
  const pts: LngLat[] = [[-73.9656, 40.765], [-73.974, 40.752], [-73.9745, 40.7462], [-73.96308, 40.74425], [-73.955, 40.7395]];
  const coords: LngLat[] = [];
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < 50; k++) coords.push([pts[i]![0] + ((pts[i + 1]![0] - pts[i]![0]) * k) / 50, pts[i]![1] + ((pts[i + 1]![1] - pts[i]![1]) * k) / 50]);
  coords.push(pts[pts.length - 1]!);
  it('the entry gets the $6.00 Queens-Midtown/Carey credit; the tunnel itself is charged as before', () => {
    const r = matchTolls({ coords, runs: [], facilities, options: at(TUE_NOON), duration: 900 });
    const z = zoneCharges(r);
    expect(z.map((c) => c.quote!.amount)).toEqual([15.6]);
    expect(r.charges.some((c) => c.facility?.id === 'mta-queens-midtown-tunnel' && c.kind === 'point')).toBe(true);
  });
  it('a route the router calls toll-free is not "verified" free when it enters the zone', () => {
    expect(checkTollFree(coords, facilities)).toMatchObject({ free: false, suspect: expect.arrayContaining(['NYC Congestion Relief Zone']) as unknown });
  });
});
