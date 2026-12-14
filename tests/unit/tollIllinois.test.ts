import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cluster } from '../../scripts/tolls/illinois-geometry.mjs';
import { parse2026, parse2027 } from '../../scripts/tolls/ops/illinois-rates.mjs';
import { rowFor } from '../../scripts/tolls/ops/illinois.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { Facility, TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

type Row = { plaza: string; n: number; ramp: boolean; name: string; cols: Record<string, number[]> & { plate: number[]; invoice: number[]; ipass: number[] } };

// Illinois Tollway (Part T1-B). Text laid out as `pdftotext -layout` prints the official rate PDFs
// (agency.illinoistollway.com, read 2026-12-14); the layout, wrapped names and ramp asterisks are the real ones.
const SAMPLE_27 = `
Jane Addams Memorial Tollway
                           I-PASS           $1.50       $5.25           $7.85          $13.75          $3.45          $6.00          $10.30
South Beloit        1      Pay By Plate     $2.25       $7.90           $11.80         $20.65          $5.20          $9.00          $15.45
                           Invoice          $3.00      $10.50          $15.70         $27.50          $6.90          $12.00         $20.60
Illinois 47                I-PASS           $0.70       $2.60           $3.95          $6.90          $1.80          $3.20           $5.25
(EB Exit/WB         6      Pay By Plate     $1.05       $3.90           $5.95          $10.35          $2.70          $4.80           $7.90
Entrance)*                 Invoice          $1.40       $5.20           $7.90          $13.80          $3.60          $6.40          $10.50
Illinois 47 (EB            I-PASS           $0.50       $1.65          $2.30           $4.15          $1.10          $1.90           $3.20
Entrance/WB         6      Pay By Plate     $0.75       $2.50          $3.45           $6.25          $1.65          $2.85           $4.80
Exit)*                     Invoice          $1.00       $3.30          $4.60           $8.30          $2.20          $3.80           $6.40
*Denotes ramp plaza
`;
// the same page with the Invoice line of the last plaza cut off
const CUT_27 = SAMPLE_27.split('\n').filter((l) => !l.includes('Exit)*')).join('\n');

const SAMPLE_26 = `
Toll Plaza Name                  No.   2 axles/6 tires   3-4 axles   5+ axles
South Beloit Mainline                  1         $4.05           $6.00      $10.60        $2.65          $4.65       $7.95
Willow Springs Rd/75th St.            34         $2.45           $3.55       $6.35       $1..60          $2.85       $4.75
Lively Boulevard                  I-PASS         $0.55           $0.80      $1.40         $0.35          $0.60       $1.00
                        320
Mainline                        Pay Online       $0.80           $1.20      $2.10         $0.55          $0.95       $1.50
`;

describe('Illinois Tollway 2027 rate document', () => {
  const rows = parse2027([SAMPLE_27]) as Row[];
  it('reads three payment lines per plaza and drops the passenger column', () => {
    expect(rows.map((r) => [r.plaza, r.n, r.ramp])).toEqual([['1', 0, false], ['6', 0, true], ['6', 1, true]]);
    expect(rows[0]!.cols.ipass).toEqual([525, 785, 1375, 345, 600, 1030]);
    expect(rows[0]!.cols.plate[2]!).toBe(2065);
    expect(rows[0]!.cols.invoice[2]!).toBe(2750);
  });
  it('joins wrapped plaza names and keeps same-number variants apart', () => {
    expect(rows[1]!.name).toBe('Illinois 47 (EB Exit/WB Entrance)');
    expect(rows[1]!.cols.ipass[2]!).toBe(690);
    expect(rows[2]!.name).toBe('Illinois 47 (EB Entrance/WB Exit)');
    expect(rows[2]!.cols.ipass[2]!).toBe(415);
  });
  it('fails loudly on an incomplete group or a changed layout', () => {
    expect(() => parse2027([CUT_27])).toThrow(/incomplete plaza group/);
    expect(() => parse2027(['no rates here'])).toThrow(/no plaza rows/);
  });
});

describe('Illinois Tollway 2026 rate document', () => {
  const rows = parse2026([SAMPLE_26]) as Row[];
  it('reads one line per plaza, and the I-PASS and Pay Online lines of Illinois 390', () => {
    expect(rows.map((r) => r.plaza)).toEqual(['1', '34', '320']);
    expect(rows[0]!.cols.ipass).toEqual([405, 600, 1060, 265, 465, 795]);
    expect(rows[2]!.cols.ipass[2]!).toBe(140);
    expect(rows[2]!.cols.plate[2]!).toBe(210);
  });
  it('repairs the one misprinted cell ($1..60)', () => {
    expect(rows[1]!.cols.ipass[3]!).toBe(160);
  });
});

describe('plaza rows and geometry', () => {
  it('prices a plaza from its only row, or from same-rate variants, never from differing ones', () => {
    const [a, b] = (parse2027([SAMPLE_27]) as Row[]).filter((r) => r.plaza === '6');
    expect(rowFor([a!])).toBe(a);
    expect(rowFor([a!, b!])).toBeNull();
    expect(rowFor([a!, { ...a!, name: 'same rates' }])).toBe(a);
    expect(rowFor([])).toBeNull();
  });
  it('clusters lane gantries of one carriageway and keeps the two carriageways apart', () => {
    const g = (id: number, lng: number, lat: number, h: number) => ({ id, at: [lng, lat], h, d: 0, ramp: false });
    const c = cluster([g(1, -88.3089, 41.7969, 86), g(2, -88.3092, 41.7973, 85), g(3, -88.3096, 41.797, 265), g(4, -88.3092, 41.7966, 265)]);
    expect(c.map((x: { bearing: number; osm: number[] }) => [x.bearing, x.osm])).toEqual([[86, [1, 2]], [265, [3, 4]]]);
  });
});

const facility = (): Facility => allFacilities().find((f) => f.id === 'illinois-tollway')!;
const trips = JSON.parse(readFileSync('tests/fixtures/valhalla-illinois.json', 'utf8')) as { trip: TruckTrip; alternates: Array<{ trip: TruckTrip }> };
// recorded 2026-12-14: first = Rockford → O'Hare (I-90 east, I-290, IL 390), second = I-80 Indiana line → Wisconsin line (I-294/I-94 north)
const [jane, tri] = [trips.trip, trips.alternates[0]!.trip].map(parseTrip) as [Route, Route];
const opts = (iso: string, o: Partial<TollOptions> = {}): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse(iso), ...o });
const run = (r: Route, o: TollOptions, facilities: Facility[] = [facility()]) => matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
const plazas = (m: ReturnType<typeof run>) => m.charges.map((c) => [/plaza (\w+)/.exec(c.point?.name ?? '')?.[1], c.quote?.amount]);

describe('Illinois Tollway (recorded Valhalla truck routes)', () => {
  it('Rockford → O\'Hare pays the plazas on its path, 2026 I-PASS daytime (large class)', () => {
    const m = run(jane, opts('2026-12-14T10:00:00-06:00'));
    // Marengo mainline, the Randall Road exit ramp the route takes, Elgin mainline, the I-290/IL 53 ramp, three IL 390 plazas
    expect(plazas(m)).toEqual([['7', 16.95], ['8', 6.35], ['9', 8.45], ['15', 3.2], ['324', 1.8], ['322', 1.4], ['320', 1.4]]);
    expect(m).toMatchObject({ complete: true });
    expect(m.known).toBeCloseTo(39.55, 2);
  });
  it('the 2027 schedule applies from 2027-01-01', () => {
    const m = run(jane, opts('2027-03-02T10:00:00-06:00'));
    expect(plazas(m).map((p) => p[1])).toEqual([22, 8.25, 11, 4.15, 2.3, 1.8, 1.8]);
    expect(m.known).toBeCloseTo(51.3, 2);
  });
  it('I-80 → Wisconsin over the Tri-State pays five mainline plazas northbound', () => {
    const m = run(tri, opts('2026-12-14T10:00:00-06:00'));
    expect(plazas(m)).toEqual([['41', 8.45], ['39', 8.45], ['35', 8.45], ['29', 10.6], ['21', 15.9]]);
    expect(m.known).toBeCloseTo(51.85, 2);
  });
  it('pays the overnight rate at night, Pay By Plate and Invoice in 2027', () => {
    expect(plazas(run(tri, opts('2026-12-14T23:00:00-06:00'))).map((p) => p[1])).toEqual([6.35, 6.35, 6.35, 7.95, 11.95]);
    const plate = run(tri, opts('2027-03-02T10:00:00-06:00', { payment: 'plate' }));
    expect(plazas(plate).map((p) => p[1])).toEqual([16.5, 16.5, 16.5, 20.65, 31]);
    expect(run(tri, opts('2027-03-02T10:00:00-06:00', { payment: 'cash' })).known).toBeCloseTo(134.8, 2);
  });
  it('a ramp gantry only charges a route that uses the ramp (without radiusM the mainline route would pay many more)', () => {
    const loose = facility();
    loose.points = loose.points!.map((p) => ({ id: p.id, name: p.name, at: p.at, bearing: p.bearing }));
    expect(run(jane, opts('2026-12-14T10:00:00-06:00'), [loose]).charges.filter((c) => c.kind === 'point').length).toBeGreaterThan(7);
  });
});
