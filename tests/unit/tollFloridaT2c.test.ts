import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRegion } from '../../scripts/tolls/ops/florida-rates.mjs';
import { ROWS, byAxles as cfxAxles, chartUrl, parseChart, tagRows } from '../../scripts/tolls/ops/cfx.mjs';
import { calcItems, parseMapData } from '../../scripts/tolls/cfx-geometry.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T2-C: FDOT facilities printed in Florida's Turnpike Enterprise region PDFs (read 2026-12-15).
describe('T2-C FDOT tables in the FTE region PDFs', () => {
  const head = (h: string) => `                              ${h}\n                         SunPass Rate                        TOLL-BY-PLATE Rate\n     Mile Post - Description      2 Axle 3 Axle 4 Axle 5 Axle      Axles   2 Axle 3 Axle 4 Axle 5 Axle     Axles`;
  it('a label split around its values ("1 - PINELLAS BAYWAY II" … "(WEST PLAZA)") is one plaza row', () => {
    const t = parseRegion(
      [
        head('PINELLAS BAYWAY SYSTEM (SR 682 and SR 679)'),
        '1 - PINELLAS BAYWAY II',
        '                                   $0.58      $1.16     $1.74     $2.32      $0.58     $1.08      $2.16     $3.24      $4.32     $1.08',
        '(WEST PLAZA)',
        '                                  FDOT Toll Rates - Effective September 22, 2023',
        head('GARCON POINT BRIDGE'),
        '5 - GARCON POINT PLAZA      $2.30   $4.60     $6.90    $9.20    $2.30   $2.75    $5.50    $8.25    $11.00   $2.75',
        '                           FDOT Toll Rates - Effective September 28, 2025',
      ].join('\n'),
    );
    expect(t.map((x) => [x.facility, x.effective])).toEqual([
      ['fl-pinellas-bayway', '2023-09-22'],
      ['fl-garcon-point', '2025-09-28'],
    ]);
    expect(t[0]!.rows[0]).toEqual({ mp: '1', label: '1 - PINELLAS BAYWAY II (WEST PLAZA)', plaza: true, sunpass: [58, 116, 174, 232, 58], plate: [108, 216, 324, 432, 108] });
  });
});

// CFX rate chart "CFX Toll Rates as of July 1, 2026" (pdftotext -layout excerpt, read 2026-12-15)
describe('T2-C CFX rate chart and calculator data', () => {
  const chart = [
    '                                                       CFX Toll Rates as of July 1, 2026',
    '                                                       2 Axles A      3 Axles     4 Axles   5 Axles   2 Axles A   3 Axles     4 Axles     5 Axles',
    '                                                   B',
    '                 Beachline West Main Plaza (TPK)          $1.38         $2.08       $2.40     $3.11      $1.38       $2.08        $2.40     $3.11',
    '                 Dallas Main Plaza C                      $0.64         $0.95       $1.27     $1.27      $1.28       $1.90        $2.54     $2.54',
    '   SR 528',
    '                 Good Homes Road D                        $0.28         $0.28       $0.28     $0.28      $0.56       $0.56        $0.56     $0.56',
    '                 C.R. 437A                                $0.70         $0.70       $0.70     $0.70      $1.40       $1.40        $1.40     $1.40',
  ].join('\n');
  it('reads the date and every row (footnote letters dropped)', () => {
    const c = parseChart(chart);
    expect(c.effective).toBe('2026-07-01');
    expect(c.rows.map((r) => r.label)).toEqual(['Beachline West Main Plaza (TPK)', 'Dallas Main Plaza', 'Good Homes Road', 'C.R. 437A']);
    expect(c.rows[1]).toEqual({ label: 'Dallas Main Plaza', electronic: [64, 95, 127, 127], plate: [128, 190, 254, 254] });
    expect(() => parseChart(chart.replace('$2.54     $2.54', '$2.54'))).toThrow(/bad row/);
    expect(() => parseChart(chart.replace('as of July 1, 2026', ''))).toThrow(/title/);
  });
  it('a chart whose rows changed fails; more than five axles pay the 5-axle rate', () => {
    expect(() => tagRows(parseChart(chart).rows)).toThrow(/rows changed/);
    const all = ROWS.map(([label]) => ({ label, electronic: [1, 2, 3, 4], plate: [2, 4, 6, 8] }));
    expect(tagRows(all)[6]).toMatchObject({ label: 'Dallas Main Plaza', facility: 'cfx-beachline-east', items: ['441'] });
    expect(cfxAxles([64, 95, 127, 127])).toEqual([64, 95, 127, 127, 127, 127]);
  });
  it('finds the chart PDF and the calculator data', () => {
    expect(chartUrl('<a href="https://www.cfxway.com/wp-content/uploads/2026/07/CFX-Toll-Rates-As-of-July-1-2026-FINAL.pdf">')).toMatch(/July-1-2026/);
    const html = `<script>var mapData = {"expressways":[{"id":"1","name":"SR 408","toll_plazas":[{"id":"442","name":"Hiawassee Main Plaza","lat":"28.548","lng":"-81.492","prices":[]}],"interchanges":[{"id":"1416","name":"N. Hiawassee Rd.","lat":"28.548","lng":"-81.476","ramps":{"W":{"on_ramp":null,"off_ramp":{"epass_price":"0.70,0.70","paybyplate_price":"1.40,1.40"}},"E":{"on_ramp":{"epass_price":"","paybyplate_price":""},"off_ramp":null}}},{"id":"1417","name":"N. Kirkman Rd.","lat":"28.5","lng":"-81.4","ramps":{}}]}]};</script>`;
    const items = calcItems(parseMapData(html));
    expect(items.map((x) => [x.id, x.kind])).toEqual([
      ['442', 'plaza'],
      ['1416', 'ramps'],
    ]);
    expect(items[1]!.ramps).toEqual([{ bound: 'W', kind: 'off_ramp', epass: [0.7, 0.7], plate: [1.4, 1.4] }]);
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2c.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2c.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb, 5 axles.
describe('T2-C FDOT facilities (recorded Valhalla truck routes)', () => {
  it('Sunshine Skyway: one toll per crossing, at the North Plaza southbound and the South Plaza northbound', () => {
    expect(priced('skyway-sb')).toEqual([['15 – NORTH PLAZA', 4.64]]);
    expect(priced('skyway-nb')).toEqual([['6 – SOUTH PLAZA', 4.64]]);
    expect(priced('skyway-sb', { payment: 'plate' })).toEqual([['15 – NORTH PLAZA', 6.48]]);
  });
  it('Alligator Alley, Naples → Weston: the West Plaza charges eastbound, the East Plaza is passed free', () => {
    expect(priced('alligator-eb')).toEqual([['100 – WEST TOLL PLAZA', 12.72]]);
    expect(priced('alligator-eb', { payment: 'plate' })).toEqual([['100 – WEST TOLL PLAZA', 14.04]]);
  });
  it('Garcon Point Bridge (both directions) and the Pinellas Bayway West Plaza (eastbound)', () => {
    expect(priced('garcon')).toEqual([['5 – GARCON POINT PLAZA', 9.2]]);
    expect(priced('bayway')).toEqual([['1 – PINELLAS BAYWAY II (WEST PLAZA)', 2.32]]);
  });
  it("Western Beltway Part C, I-4 → SR 429 north to exit 19: FDOT's plaza, then CFX's Independence plaza", () => {
    expect(priced('western-beltway')).toEqual([
      ['7 – WESTERN BELTWAY PLAZA', 4.64],
      ['Independence Main Plaza', 3.78],
    ]);
  });
});

describe('T2-C CFX (recorded Valhalla truck routes)', () => {
  it('SR 408 eastbound, Florida\'s Turnpike → Alafaya Trail: four plazas (CFX calculator, 5 axles: $12.44 E-PASS, $24.88 Pay By Plate)', () => {
    const r = priced('sr408-eb');
    expect(r.map((x) => x[0])).toEqual(['Hiawassee Main Plaza', 'Pine Hills Main Plaza', 'Conway Main Plaza', 'Dean Main Plaza']);
    expect(match('sr408-eb').known).toBeCloseTo(12.44, 2);
    expect(match('sr408-eb', { payment: 'plate' }).known).toBeCloseTo(24.88, 2);
  });
  it('SR 417 northbound to Curry Ford Road: three plazas, the exit ramp is free northbound', () => {
    expect(priced('sr417-nb')).toEqual([
      ['John Young Main Plaza', 3.78],
      ['Boggy Creek Main Plaza', 3.78],
      ['Curry Ford Main Plaza', 3.11],
    ]);
  });
  it('Beachline east to I-95: CFX\'s Beachline plaza, then Dallas with FDOT\'s portion ($1.27 + $0.28)', () => {
    expect(priced('beachline-eb')).toEqual([
      ['Beachline Main Plaza', 3.21],
      ['Dallas Main Plaza (CFX + FDOT portions)', 1.55],
    ]);
  });
  it('Osceola Parkway (calculator rates), Poinciana Parkway and an SR 414 entry ramp', () => {
    expect(priced('osceola-pkwy')).toEqual([['Shingle Creek Main Plaza', 10.38]]);
    expect(priced('poinciana')).toEqual([
      ['Koa Main Plaza', 1.36],
      ['Marigold Main Plaza', 5.58],
    ]);
    expect(priced('apopka-wekiva')).toEqual([['Hiawassee Road (ramp)', 0.35]]);
  });
});
