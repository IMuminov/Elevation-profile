import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nMinus1, parseCcrma, parseCtts, parseFbctra, placeRows, upTo6 } from '../../scripts/tolls/ops/texas-rates.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T2-B: excerpts of TxDOT's Central Texas Turnpike System rate page, FBCTRA's toll roads page and CCRMA's rate
// sheet (pdftotext -layout), read 2026-12-15. One row per road is kept.
const AXLES = '<tr><th>Description</th><th>Statement Code</th><th>2-Axle</th><th>3-Axle</th><th>4-Axle</th><th>5-Axle</th><th>6-Axle</th></tr>';
const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const ctts = (rows: string[][][]) =>
  [
    '<p>Toll rates shown below are effective Jan. 1, 2026.</p>',
    ...rows.flatMap(([tag, non]) => [`<h4>Tag rates</h4><table>${AXLES}${row(tag!)}</table>`, `<h4>Non-tag rates</h4><table>${AXLES}${row(non!)}</table>`]),
  ].join('\n');
const CTTS = ctts([
  [
    ['Merrilltown Mainline (ML) Plaza', 'LOP-MTOWN', '$1.36', '$2.72', '$4.08', '$5.44', '$6.80'],
    ['Merrilltown Mainline (ML) Plaza', 'LOP-MTOWN', '$2.04', '$4.08', '$6.12', '$8.16', '$10.20'],
  ],
  [
    ['Ramps at Tesla Rd.', 'H13-TSLAN /H13-TSLAX', '$0.61', '$1.22', '$1.83', '$2.44', '$3.05'],
    ['Ramps at Tesla Rd.', 'H13-TSLAN/ H13-TSLAX', '$0.92', '$1.84', '$2.76', '$3.68', '$4.60'],
  ],
  [
    ['Lake Creek Mainline (ML) Plaza', 'T45-LAKEC', '$1.36', '$2.72', '$4.08', '$5.44', '$6.80'],
    ['Lake Creek Mainline (ML) Plaza', 'T45-LAKEC', '$2.04', '$4.08', '$6.12', '$8.16', '$10.20'],
  ],
  [
    ['SH 45 SE Mainlane (ML) Plaza', 'S45-SELMP', '$1.34', '$2.68', '$4.02', '$5.36', '$6.70'],
    ['SH 45 SE Mainlane (ML) Plaza', 'S45-SELMP', '$2.01', '$4.02', '$6.03', '$8.04', '$10.05'],
  ],
]);

describe('T2-B rate pages', () => {
  it('TxDOT Central Texas Turnpike: four roads by statement code, tag and non-tag; N − 1 rule for 7 axles', () => {
    const r = parseCtts(CTTS);
    expect(r.effective).toBe('2026-01-01');
    expect(r.roads.map((x) => x.facility)).toEqual(['txdot-loop-1', 'txdot-sh130', 'txdot-sh45n', 'txdot-sh45se']);
    expect(r.roads[1]!.rows[0]).toEqual({ label: 'Ramps at Tesla Rd.', segment: null, codes: ['H13-TSLAN', 'H13-TSLAX'], tag: [61, 122, 183, 244, 305], nontag: [92, 184, 276, 368, 460] });
    expect(nMinus1([134, 268, 402, 536, 670])).toEqual([134, 268, 402, 536, 670, 804]);
    expect(() => nMinus1([134, 268, 402, 540, 670])).toThrow(/N-1/);
    expect(() => parseCtts(CTTS.replace('$5.44', '$5.4'))).toThrow(/bad rate/);
    expect(() => parseCtts(CTTS.replace('effective Jan. 1, 2026', ''))).toThrow(/effective/);
    expect(() => parseCtts(CTTS.replace('<table>', '<div>'))).toThrow(/rate tables/);
    expect(() => parseCtts(CTTS.replace('>S45-SELMP<', '>X45-SELMP<'))).toThrow(/unknown or repeated road/);
  });

  const H = '<tr><th>Toll Plaza</th><th>2-Axle</th><th>3-Axle</th><th>4-Axle</th><th>5-Axle</th><th>6-Axle</th></tr>';
  const t = (title: string, rows: string[][]) => `<h4>${title}</h4><table>${H}${rows.map(row).join('')}</table>`;
  const FB = [
    '<p>There are four main lane toll plazas at Sienna Parkway, Lake Olympia, McHard and Fondren.</p>',
    t('Toll Rates for Valid Tag Transactions', [['Fondren', '$0.77', '$1.53', '$2.30', '$3.07', '$3.84']]),
    t('Toll Rates for Invalid Transaction/ Fleet', [['Fondren', '$1.54', '$3.06', '$4.60', '$6.14', '$7.68']]),
    t('Toll Rate for Non-Revenue Vehicles', [['Fondren', '$0.00', '$0.00', '$0.00', '$0.00', '$0.00']]),
    '<p>FBGPTRA operates 12 miles of the Grand Parkway (SH-99) from US-59 to Fry Rd. … the adjoining segment of the Grand Parkway</p>',
    t('Toll Rates for Valid Tag Transactions', [['Harlem', '$0.47', '$0.94', '$1.41', '$1.88', '$2.35']]),
    t('Toll Rates for Invalid Transaction/ Fleet', [['Harlem', '$0.94', '$1.88', '$2.82', '$3.76', '$4.70']]),
    '<p>The Westpark Tollway connects SH-99, the Grand Parkway, to Loop 610 in Houston.</p>',
    t('Toll Rates for Valid Tag Transactions', [['Katy Gaston', '$0.84', '$1.68', '$2.52', '$3.36', '$4.20']]),
    t('Toll Rates for Direct Connector to Grand Parkway', [
      ['Toll Rate for Valid Tag', '$0.78', '$1.56', '$2.34', '$3.12', '$3.90'],
      ['Toll Rate for Invalid / Non-Tag Transactions', '$1.56', '$3.12', '$4.68', '$6.24', '$7.80'],
    ]),
    t('Toll Rates for Invalid Transaction / Fleet', [['Katy Gaston', '$1.68', '$3.36', '$5.04', '$6.72', '$8.40']]),
  ].join('\n');

  it('FBCTRA: three roads, tag and invalid-transaction rates, the Westpark direct connector; 7 axles not published', () => {
    const r = parseFbctra(FB);
    expect(r.roads.map((x) => [x.facility, x.rows.map((y) => y.label)])).toEqual([
      ['fbctra-fort-bend-parkway', ['Fondren']],
      ['fbctra-grand-parkway', ['Harlem']],
      ['fbctra-westpark', ['Katy Gaston', 'Direct Connector to Grand Parkway']],
    ]);
    expect(r.roads[2]!.rows[1]).toEqual({ label: 'Direct Connector to Grand Parkway', tag: [78, 156, 234, 312, 390], invalid: [156, 312, 468, 624, 780] });
    expect(upTo6([47, 94, 141, 188, 235])).toEqual([47, 94, 141, 188, 235, -1]);
    expect(() => parseFbctra(FB.replace('Invalid Transaction/ Fleet</h4><table>' + H + '<tr><td>Harlem', 'Invalid Transaction/ Fleet</h4><table>' + H + '<tr><td>Harlen'))).toThrow(/no tag row/);
    expect(() => parseFbctra(FB.replace('Loop 610', 'Loop 610').replace('Westpark Tollway connects', 'tollway connects'))).toThrow(/unknown road/);
  });

  it('CCRMA SH 550: tag and pay-by-mail for 2–6 axles', () => {
    const text = [
      '                    CAMERON COUNTY REGIONAL MOBILITY AUTHORITY',
      '                                                TOLL RATES',
      'SH 550 Toll Road',
      '    Paredes Line Road                      $     0.50 $        0.67 $        1.00 $        1.33 $         1.50 $         2.00 $         2.00 $    2.66 $     2.50 $    3.33',
      '                                        PBM rates have an additional $1.00 mail processing fee per invoice.',
    ].join('\n');
    expect(parseCcrma(text)).toEqual([{ label: 'Paredes Line Road', tag: [50, 100, 150, 200, 250], pbm: [67, 133, 200, 266, 333] }]);
    expect(() => parseCcrma(text.replace('SH 550 Toll Road', ''))).toThrow(/not the SH 550/);
  });

  it('placed rows become charge points; rows with no gantry are reported', () => {
    const geo = { A: { points: [{ at: [-97, 30] as [number, number], bearing: 10, radiusM: 30 }] }, B: { points: [{ at: [-97.1, 30] as [number, number], bearing: 90, radiusM: 12, ramp: true }] } };
    const r = placeRows('f', [
      { key: 'A', label: 'A plaza', main: true, rates: { tag: [1, 2, 3, 4, 5, 6] } },
      { key: 'B', label: 'Ramps at B', main: false, rates: { tag: [1, 2, 3, 4, 5, 6] } },
      { key: 'C D', label: 'C', main: false, rates: { tag: [1, 2, 3, 4, 5, 6] } },
    ], geo);
    expect(r.points.map((p) => [p.id, p.name])).toEqual([
      ['f-a-1', 'A plaza'],
      ['f-b-1', 'Ramps at B (ramp)'],
    ]);
    expect(r.unplaced).toEqual(['C']);
  });
});

const facilities = allFacilities();
const tag: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', transponder: 'txtag', departure: Date.parse('2026-12-16T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2b.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  const m = matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...tag, ...o }, duration: r.duration });
  return m.charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);
};

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2b.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
// Expected amounts are the five-axle tag rates printed by each operator.
describe('T2-B corridors (recorded Valhalla truck routes)', () => {
  it('SH 130 around Austin (Georgetown → Mustang Ridge): the four main-lane plazas, 4 × $8.96; ramps passed are free', () => {
    const four = [
      ['Mustang Creek Mainline (ML) Plaza (H13-MUSTC)', 8.96],
      ['Cameron ML Plaza (H13-CAMRO)', 8.96],
      ['Decker Creek ML Plaza (H13-DECKC)', 8.96],
      ['Airport ML Plaza (H13-APORT)', 8.96],
    ];
    expect(priced('sh130')).toEqual(four);
    // the bypass trip ends south of Mustang Ridge: it also passes SH 130 Concession's Skyline plaza (segment 5, T2-B5)
    expect(priced('austinBypass')).toEqual([...four, ['SH 130 Skyline Plaza', 13.88]]);
  });

  it('SH 45 N, SH 45 SE and Loop 1', () => {
    expect(priced('sh45n')).toEqual([
      ['Lake Creek Mainline (ML) Plaza (T45-LAKEC)', 5.44],
      ['Heatherwilde ML Plaza (T45-HEATH)', 5.44],
    ]);
    expect(priced('sh45se')).toEqual([['SH 45 SE Mainlane (ML) Plaza (between N. Turnersville and Palmer roads) (S45-SELMP)', 5.36]]);
    // Loop 1 north to SH 45 N west: the main-lane plaza, the O'Connor connectors ($4.80, as T45-SL1) and the Parmer exit
    expect(priced('loop1b')).toEqual([
      ['Merrilltown Mainline (ML) Plaza (LOP-MTOWN)', 5.44],
      ["Ramps at O'Connor Dr. (T45-CONN/T45-CONX) (ramp)", 4.8],
      ['Ramps at Parmer Ln. (FM 734) (T45-PARMN/T45-PARMX) (ramp)', 4.72],
    ]);
    // leaving at Shoreline before the plaza: only the ramp
    expect(priced('loop1')).toEqual([['Ramps at Shoreline Dr. (LOP-SHORN) (ramp)', 3.6]]);
  });

  it('E-ZPass is not accepted in Texas: Non-tag rate on TxDOT roads (50% more)', () => {
    expect(priced('sh45se', { transponder: 'e-zpass' })).toEqual([['SH 45 SE Mainlane (ML) Plaza (between N. Turnersville and Palmer roads) (S45-SELMP)', 8.04]]);
    expect(priced('sh45se', { payment: 'plate' })).toEqual([['SH 45 SE Mainlane (ML) Plaza (between N. Turnersville and Palmer roads) (S45-SELMP)', 8.04]]);
  });

  it('Fort Bend County: Fort Bend Parkway, Grand Parkway segment D (eight plazas), Westpark Tollway', () => {
    expect(priced('fbp')).toEqual([
      ['Sienna Parkway Main Lane Plazas and Sienna Ranch Ramp Plazas', 2.05],
      ['Lake Olympia', 2.05],
      ['McHard', 2.05],
      ['Fondren', 3.07],
    ]);
    expect(priced('gp')).toEqual(['Riverpark', 'New Territory', 'US 90A', 'Harlem', 'West Bellfort', 'Peek', 'Bellaire', 'Westpark'].map((n) => [n, 1.88]));
    expect(priced('wpt')).toEqual([
      ['Katy Gaston', 3.36],
      ['Peek', 3.36],
      ['Westmoor', 3.36],
    ]);
    // no pay-by-mail: without a Texas tag, the invalid-transaction rate (twice the tag rate)
    expect(priced('wpt', { transponder: 'e-zpass' }).map((c) => c[1])).toEqual([6.72, 6.72, 6.72]);
  });

  it('SH 550 (Brownsville): Old Alice Road, Paredes Line Road, Port Spur', () => {
    expect(priced('sh550')).toEqual([
      ['Old Alice Road', 2],
      ['Paredes Line Road', 2],
      ['Port Spur', 2],
    ]);
    expect(priced('sh550', { payment: 'plate' }).map((c) => c[1])).toEqual([2.66, 2.66, 2.66]);
  });
});
