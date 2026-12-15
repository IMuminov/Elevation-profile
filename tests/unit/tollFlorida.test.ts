import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byAxles, eastern, isoDate, parseRegion } from '../../scripts/tolls/ops/florida-rates.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part T1-H: Florida's Turnpike Enterprise. Excerpts copied from FTE's region PDFs (pdftotext -layout), read 2026-12-15.
describe('T1-H rate tables', () => {
  const head = (h: string) => `                              ${h}\n                         SunPass Rate                        TOLL-BY-PLATE Rate\n     Mile Post - Description      2 Axle 3 Axle 4 Axle 5 Axle      Axles   2 Axle 3 Axle 4 Axle 5 Axle     Axles`;
  const text = [
    'Toll Rates for Florida’s Turnpike',
    '                                     TURNPIKE MAINLINE (SR 821)', // page title above the table
    head('TURNPIKE MAINLINE (SR 821)'),
    '47 - NW 27th Avenue                   $0.86   $1.72   $2.58   $3.44   $0.86   $1.16   $2.32   $3.48   $4.64   $1.16',
    '',
    '22 - BIRD ROAD PLAZA                  $1.16   $2.32   $3.48   $4.64   $1.16   $1.45   $2.90   $4.35   $5.80   $1.45',
    '                                     FDOT Toll Rates - Effective April 21, 2026',
    head('SAWGRASS EXPRESSWAY (SR 869)'),
    '19 - Lyons Road              $0.86     $0.86    $0.86    $0.86      -     $1.16    $1.16    $1.16    $1.16      -',
    '                                  FDOT Toll Rates - Effective July 1, 2023',
    head('BEACHLINE EAST EXPRESSWAY (SR 528)'),
    '26 - DALLAS PLAZA (FDOT Portion)    $0.28   $0.28   $0.28   $0.28    --     $0.56   $0.56   $0.56   $0.56    --',
    head('BEACHLINE EAST EXPRESSWAY (SR 520 RAMPS)'),
    '31 - SR 520                         $0.28   $0.28   $0.28   $0.28    --     $0.56   $0.56   $0.56   $0.56    --',
    '                                    FDOT Toll Rates - Effective July 1, 2026',
    head('I-4 CONNECTOR'),
    '0.4 - MAINLINE PLAZA',
    '                            $1.13    $2.26     $3.39    $4.52    $1.13   $1.41    $2.82    $4.23    $5.64    $1.41',
    '(S-Move)',
    '                                FDOT Toll Rates - Effective July 1, 2023',
    head('PINELLAS BAYWAY SYSTEM (SR 690 and SR 686A)'), // not a table the app reads (Gateway Expressway)
    '43 - MOUNT PLYMOUTH PLAZA $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00',
  ].join('\n');

  it('reads every mapped table with its own effective date; other FDOT tables are skipped', () => {
    const t = parseRegion(text);
    expect(t.map((x) => [x.facility, x.effective, x.rows.length])).toEqual([
      ['fl-heft', '2026-04-21', 2],
      ['fl-sawgrass', '2023-07-01', 1],
      ['fl-beachline-east', '2026-07-01', 1],
      ['fl-beachline-east', '2026-07-01', 1],
      ['fl-i4-connector', '2023-07-01', 1],
    ]);
    expect(t[0]!.rows[1]).toEqual({ mp: '22', label: '22 - BIRD ROAD PLAZA', plaza: true, sunpass: [116, 232, 348, 464, 116], plate: [145, 290, 435, 580, 145] });
    expect(t[1]!.rows[0]!.sunpass).toEqual([86, 86, 86, 86, null]);
    expect(t[4]!.rows[0]!.label).toBe('0.4 - MAINLINE PLAZA (S-Move)');
    expect(() => parseRegion(text.replace('Effective April 21, 2026', ''))).toThrow(/no effective date|bad row/);
    expect(() => parseRegion(text.replace('$4.64   $1.16   $1.45   $2.90', '$4.64   $1.16   $1.45   $2.9'))).toThrow();
  });

  it('6 and 7 axles add the additional-axle rate; a flat rate stays flat', () => {
    expect(byAxles([116, 232, 348, 464, 116])).toEqual([116, 232, 348, 464, 580, 696]);
    expect(byAxles([86, 86, 86, 86, null])).toEqual([86, 86, 86, 86, 86, 86]);
  });

  it('effective dates in Florida local time (EDT / EST)', () => {
    expect(isoDate('August 14, 2026')).toBe('2026-08-14');
    expect(eastern('2026-08-14')).toBe('2026-08-14T00:00:00-04:00');
    expect(eastern('2025-02-21')).toBe('2025-02-21T00:00:00-05:00');
    expect(eastern('2026-03-08')).toBe('2026-03-08T00:00:00-04:00');
    expect(eastern('2026-11-01')).toBe('2026-11-01T00:00:00-05:00');
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t1h.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.point?.name, c.quote?.amount ?? null]);

// Recorded 2026-12-15 (tests/fixtures/valhalla-t1h.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
describe('T1-H corridors (recorded Valhalla truck routes)', () => {
  it('HEFT, Florida City → Miami Lakes: three mainline plazas and the NW 57th Avenue exit ramp', () => {
    expect(priced('heft')).toEqual([
      ['10 – HOMESTEAD PLAZA', 4.64],
      ['22 – BIRD ROAD PLAZA', 4.64],
      ['32 – OKEECHOBEE PLAZA', 4.64],
      ['43 – NW 57th Avenue (ramp)', 2.32],
    ]);
    expect(match('heft', { payment: 'plate' }).known).toBe(20.84);
    // a transponder Florida does not accept is billed TOLL-BY-PLATE
    expect(match('heft', { transponder: 'txtag' }).known).toBe(20.84);
  });
  it('Turnpike, Fort Pierce → Kissimmee: Fort Pierce and Three Lakes plazas; exit 242 has no toll', () => {
    expect(priced('tpk')).toEqual([
      ['154 – FORT PIERCE PLAZA', 8.85],
      ['236 – THREE LAKES PLAZA', 10.35],
    ]);
  });
  it('Veterans and Suncoast, Tampa → Brooksville: two Veterans plazas, Anclote and Spring Hill, the SR 50 exit ramp', () => {
    expect(priced('suncoast')).toEqual([
      ['6 – ANDERSON PLAZA', 4.64],
      ['11 – SUGARWOOD PLAZA', 3.44],
      ['21 – ANCLOTE PLAZA', 4.64],
      ['32 – SPRING HILL PLAZA', 4.64],
      ['46 – SR 50 (ramp)', 1.12],
    ]);
    expect(match('suncoast').known).toBe(18.48);
  });
});
