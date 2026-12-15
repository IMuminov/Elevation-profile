import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SH249, SH99, parseCtts } from '../../scripts/tolls/ops/texas-rates.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T2-B3: excerpts of TxDOT's "SH 99 Grand Parkway System toll rates" and "SH 249 toll rates" pages, read 2026-12-15.
const AXLES = '<tr><th>Description</th><th>Statement Code</th><th>2-Axle</th><th>3-Axle</th><th>4-Axle</th><th>5-Axle</th><th>6-Axle</th></tr>';
const row = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const page = (pairs: Array<[string, string[], string[]]>) =>
  [
    '<p>Drivers without a toll tag pay 50 percent more on SH 99. Toll rates shown below are effective Jan. 1, 2026.</p>',
    ...pairs.flatMap(([seg, tag, non]) => [`<h3>${seg}</h3><h4>Tag rates</h4><p>Search</p><table>${AXLES}${row(tag)}</table>`, `<h4>Non-tag rates</h4><p>Search</p><table>${AXLES}${row(non)}</table>`]),
  ].join('\n');
const SH99_HTML = page([
  ['Segment E', ['Spencer Mainlane Plaza (ML) (south of FM 529)*', 'GPW-SPNML', '$2.56', '$5.12', '$7.68', '$10.24', '$12.80'], ['Spencer Mainlane Plaza (ML) (south of FM 529)*', 'GPW-SPNML', '$3.84', '$7.68', '$11.52', '$15.36', '$19.20']],
  ['Segment I-2', ['SH 146 Bus. ML (west of SH 146)', 'GPW-146BE/ GPW-146BW', '$0.68', '$1.36', '$2.04', '$2.72', '$3.40'], ['SH 146 Bus. ML (west of SH 146)', 'GPW-146BE/ GPW-146BW', '$1.02', '$2.04', '$3.06', '$4.08', '$5.10']],
]);

describe('T2-B3 rate pages', () => {
  it('SH 99: one facility, segments merged in page order, segment heading kept', () => {
    const r = parseCtts(SH99_HTML, SH99, 2);
    expect(r.effective).toBe('2026-01-01');
    expect(r.roads.map((x) => x.facility)).toEqual(['txdot-sh99']);
    expect(r.roads[0]!.rows.map((x) => [x.segment, x.codes.join('/'), x.tag[3], x.nontag[3]])).toEqual([
      ['Segment E', 'GPW-SPNML', 1024, 1536],
      ['Segment I-2', 'GPW-146BE/GPW-146BW', 272, 408],
    ]);
    // the page must have the expected number of table pairs, and every road must be on it
    expect(() => parseCtts(SH99_HTML, SH99, 8)).toThrow(/rate tables/);
    expect(() => parseCtts(SH99_HTML, [...SH99, ...SH249], 2)).toThrow(/unknown or repeated road|roads, expected/);
    expect(() => parseCtts(SH99_HTML.replace('>GPW-SPNML<', '>XPW-SPNML<').replace('>GPW-SPNML<', '>XPW-SPNML<'), SH99, 2)).toThrow(/unknown or repeated road/);
  });
});

const facilities = allFacilities();
const tag: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', transponder: 'txtag', departure: Date.parse('2026-12-16T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2b3.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  const m = matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...tag, ...o }, duration: r.duration });
  return m.charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);
};

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2b3.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
// Expected amounts are TxDOT's printed five-axle tag rates (effective 2026-01-01).
describe('T2-B3 corridors (recorded Valhalla truck routes)', () => {
  it('SH 99 west and north: I-10 Katy → I-45 Spring, six main-lane plazas ($39.40)', () => {
    expect(priced('gpWest')).toEqual([
      ['Segment E: Spencer Mainlane Plaza (ML) (south of FM 529) (GPW-SPNML)', 10.24],
      ['Segment E: Northwest ML (south of US 290) (GPW-NWML)', 5.32],
      ['Segment F-1: Cumberland/Mason ML (north of US 290) (GPW-CMBML)', 7],
      ['Segment F-1: Old Boudreaux/SH 249 ML (west of SH 249) (GPW-OBML)', 4.92],
      ['Segment F-2: Champions Forest ML (west of FM 2920) (GPW-CFML)', 6.2],
      ['Segment F-2: Mossy Oaks ML (west of I-45) (GPW-MOKML)', 5.72],
    ]);
  });

  it('SH 99 north and east: I-45 Spring → I-10 Baytown, six main-lane plazas (two on the two-way road east of US 59)', () => {
    expect(priced('gpNorth')).toEqual([
      ['Segment G: Riley Fuzzel ML (east of I-45) (GPW-RFZML)', 2.24],
      ['Segment G: Hardy ML (east of Hardy Toll Rd.) (GPW-HRDML)', 3.36],
      ['Segment G: Valley Ranch ML (west of I-69/US 59) (GPW-VRML)', 9],
      ['Segment H: 1485 ML (west of FM 1485) (GPW-1485ML)', 8.28],
      ['Segment H: Wolf Trot ML (west of Wolf Trot) (GPW-WLFML)', 14.36],
      ['Segment I-1: SH 146 ML (north of SH 146) (GPW-146ML)', 14.52],
    ]);
  });

  it('SH 99 segment I-2: I-10 Baytown → SH 146 La Porte; E-ZPass and plate pay Non-tag', () => {
    const three = [
      ['Segment I-2: SH 99 Cotton Lake Plaza ML (south of FM 565) (GPW-CLPML)', 9],
      ['Segment I-2: FM 1405 ML (GPW-1405M)', 2.6],
      ['Segment I-2: SH 146 Bus. ML (west of SH 146) (GPW-146BE/GPW-146BW)', 2.72],
    ];
    expect(priced('gpSouth')).toEqual(three);
    expect(priced('gpSouth', { transponder: 'e-zpass' }).map((c) => c[1])).toEqual([13.52, 3.92, 4.08]);
    expect(priced('gpSouth', { payment: 'plate' }).map((c) => c[1])).toEqual([13.52, 3.92, 4.08]);
  });

  it('segment D north of Fry Rd is free (Harris County): only the FBCTRA Westpark plaza and the Morton Rd exit ramp used', () => {
    expect(priced('gpD')).toEqual([
      ['Westpark', 1.88],
      ['Segment E: Ramps at Morton Rd. (GPW-MRTX/GPW-MRTN) (ramp)', 2.76],
    ]);
  });

  it('SH 249 Aggie Expressway: Tomball → Todd Mission, both main-lane gantries', () => {
    expect(priced('sh249')).toEqual([
      ['Section 1A: Mainlane Gantry north of FM 149 (249-148ML)', 8.12],
      ['Section 1B: Mainlane Gantry north of CR 115 (249-174ML)', 10.6],
    ]);
  });
});
