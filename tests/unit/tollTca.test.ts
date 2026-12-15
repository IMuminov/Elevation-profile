import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCard, tariff } from '../../scripts/tolls/ops/tca.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// The Toll Roads rate card (FY 2027, "Rates effective July 1, 2026"), page "Five or More Axle Vehicles", first block,
// as pdftotext -layout prints it: two columns of toll points.
const two = (l: string, r = '') => (r ? l.padEnd(90) + r : l);
const BLOCK = [
  two('      TOLL ROAD                                                    Account Non-Account', 'TOLL ROAD                                                         Account Non-Account'),
  two('Toll Point                 Monday through Friday - Southbound      Toll Rate Toll Rate', 'Toll Point                    Monday through Friday - Southbound        Toll Rate Toll Rate'),
  two('Orange Grove MAINLINE                 12:00 a.m. - 6:59 a.m.       $13.12     $15.12', 'Irvine Ranch MAINLINE                     12:00 a.m. - 6:59 a.m.        $11.40    $14.12'),
  two('                                      7:00 a.m. - 7:29 a.m.        $14.40     $15.12', '                                          7:00 a.m. - 7:29 a.m.         $13.40    $14.12'),
  two('                                      7:30 a.m. - 8:29 a.m.        $15.12     $15.12', '                                          7:30 a.m. - 8:29 a.m.         $14.12    $14.12'),
  two('                                      8:30 a.m. - 8:59 a.m.        $14.40     $15.12', '                                          8:30 a.m. - 8:59 a.m.         $13.40    $14.12'),
  two('                                      9:00 a.m. - 11:59 p.m.       $13.12     $15.12', '                                          9:00 a.m. - 11:59 p.m.        $11.40    $14.12'),
  two('                           Monday through Friday - Northbound', '                      Monday through Friday - Northbound'),
  two('                                      12:00 a.m. - 3:59 p.m.       $13.12     $15.12', '                                          12:00 a.m. - 3:59 p.m.        $11.40    $14.12'),
  two('                                      4:00 p.m. - 4:59 p.m.        $14.40     $15.12', '                                          4:00 p.m. - 4:59 p.m.         $13.40    $14.12'),
  two('                                      5:00 p.m. - 5:59 p.m.        $15.12     $15.12', '                                          5:00 p.m. - 5:59 p.m.         $14.12    $14.12'),
  two('                                      6:00 p.m. - 6:59 p.m.        $14.40     $15.12', '                                          6:00 p.m. - 6:59 p.m.         $13.40    $14.12'),
  two('                                      7:00 p.m. - 11:59 p.m.       $13.12     $15.12', '                                          7:00 p.m. - 11:59 p.m.        $11.40    $14.12'),
  two('                           Saturday and Sunday - Both Directions', '                      Saturday and Sunday - Both Directions'),
  two('                                      12:00 a.m. - 11:59 p.m.      $13.12     $15.12', '                                          12:00 a.m. - 11:59 p.m.       $11.40    $14.12'),
  two('                           All Days', '                      All Days'),
  two('Irvine Blvd - East                    12:00 a.m. - 11:59 p.m.       $2.28      $2.28', 'Chapman/Santiago Cyn Rd                   12:00 a.m. - 11:59 p.m.       No Toll   No Toll'),
].join('\n');
const page = (title: string) => `   Rate Card: ${title}\nRates effective July 1, 2026.\n\n${BLOCK}\n`;
const TEXT = [page('Two-axle Vehicles and Motorcycles'), page('Three and Four-axle Vehicles'), page('Five or More Axle Vehicles')].join('\f');

describe('TCA rate card', () => {
  it('reads both columns: points, directions, time bands and No Toll rows', () => {
    const card = parseCard(TEXT);
    expect(card.effective).toBe('2026-07-01');
    const rows = card.cards[2]!.rows;
    expect(card.cards[2]!.axles).toEqual([5, 6, 7]);
    expect(new Set(rows.map((r) => r.name))).toEqual(new Set(['Orange Grove MAINLINE', 'Irvine Blvd - East', 'Irvine Ranch MAINLINE', 'Chapman/Santiago Cyn Rd']));
    expect(rows.find((r) => r.name === 'Irvine Ranch MAINLINE' && r.dir === 'NB' && r.from === 17 * 60)).toEqual({
      name: 'Irvine Ranch MAINLINE', dir: 'NB', from: 1020, to: 1080, account: 1412, nonAccount: 1412,
    });
    expect(rows.find((r) => r.name === 'Chapman/Santiago Cyn Rd')).toMatchObject({ dir: 'ALL', account: 0 });
  });
  it('builds weekday slot columns per direction, a weekend column and the Non-Account rate', () => {
    type Site = [string, string, Array<[number, number, number, string]>];
    const sites: Record<string, Site> = {
      'Orange Grove MAINLINE': ['eastern', 'main', [[-117.723525, 33.711751, 19, 'NB']]],
      'Irvine Blvd - East': ['eastern', 'ramp', [[-117.736844, 33.694314, 56, 'ALL']]],
      'Irvine Ranch MAINLINE': ['eastern', 'main', [[-117.775011, 33.730754, 35, 'NB'], [-117.77073, 33.736323, 215, 'SB']]],
    };
    const t = tariff(parseCard(TEXT), sites);
    const nb = t.rates['tca-irvine-ranch-mainline-1']!['*']!;
    const sb = t.rates['tca-irvine-ranch-mainline-2']!['*']!;
    expect(nb['fastrak-0730']![3]).toBe(1140);
    expect(sb['fastrak-0730']![3]).toBe(1412);
    expect(nb['fastrak-1700']![3]).toBe(1412);
    expect(nb['fastrak-weekend']![5]).toBe(1140);
    expect(sb.nonaccount).toEqual([1412, 1412, 1412, 1412, 1412, 1412]);
  });
  it('fails loudly when a card page is missing', () => {
    expect(() => parseCard(TEXT.split('\f').slice(0, 2).join('\f'))).toThrow(/Five or More Axle/);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-tca.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const TUESDAY = Date.parse('2026-12-15T07:45:00-08:00');
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'fastrak', agency: 'other', departure: TUESDAY };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-tca.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};

describe('The Toll Roads (recorded Valhalla truck routes)', () => {
  it('241 north on a weekday morning: FasTrak by time and direction at each main-line plaza', () => {
    expect(priced('241-nb')).toEqual([
      ['Foothill Transportation Corridor Oso Bridge MAINLINE', 11.16],
      ['Foothill Transportation Corridor Tomato Springs MAINLINE', 18.2],
      ['Eastern Transportation Corridor Windy Ridge MAINLINE', 16.84],
    ]);
  });
  it('241 south with E-ZPass: Non-Account rates', () => {
    expect(priced('241-sb', { transponder: undefined })).toEqual([
      ['Eastern Transportation Corridor Windy Ridge MAINLINE', 19.04],
      ['Foothill Transportation Corridor Tomato Springs MAINLINE', 18.2],
      ['Foothill Transportation Corridor Oso Bridge MAINLINE', 11.16],
    ]);
  });
  it('a ramp gantry is charged only when the route uses the ramp', () => {
    expect(priced('241-sb-alton')).toEqual([
      ['Foothill Transportation Corridor Alton Pkwy', 2.91],
      ['Foothill Transportation Corridor Oso Bridge MAINLINE', 11.16],
    ]);
    expect(priced('73-sb')).toEqual([['San Joaquin Hills Transportation Corridor Catalina View MAINLINE', 29.84]]);
  });
  it('73 north: weekday AM shoulder, and the weekend rate', () => {
    expect(priced('73-nb')).toEqual([['San Joaquin Hills Transportation Corridor Catalina View MAINLINE', 35.64]]);
    expect(priced('73-nb', { departure: Date.parse('2026-12-19T07:45:00-08:00') })).toEqual([
      ['San Joaquin Hills Transportation Corridor Catalina View MAINLINE', 28.56],
    ]);
  });
  it('261 and 133 north', () => {
    expect(priced('261-nb')).toEqual([['Eastern Transportation Corridor Irvine Ranch MAINLINE', 11.4]]);
    expect(priced('133-nb')).toEqual([
      ['Eastern Transportation Corridor Orange Grove MAINLINE', 13.12],
      ['Eastern Transportation Corridor Windy Ridge MAINLINE', 16.84],
    ]);
  });
});
