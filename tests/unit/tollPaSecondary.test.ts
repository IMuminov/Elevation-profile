import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SECONDARY, axleClasses, bboxPages, beltwayMapRates, gantriesFromAxleMap, gantriesFromTable, pairGrid, parseRule, tablePage } from '../../scripts/tolls/ops/pennsylvania-secondary.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Part T1-G2: PA Turnpike secondary roads. Excerpts copied from the official PA Turnpike 2026 and 2027 E-ZPass and
// Toll By Plate schedules (read 2026-12-15).
const m43 = SECONDARY['43'];
const EZ43 = [
  '                                                Turnpike 43                              MON/FAYETTE EXPRESSWAY',
  'E-ZPass Toll Schedule',
  'Exit 4 – Haydentown/Rubles Mill (M04)         $1.71     $3.30     $4.30        $5.88     $6.91     (Toll Paid Entry Southbound and Exit Northbound)',
  'Milepost 5 – Mainline Toll Point (M05)        $2.16     $4.30     $6.45        $8.49     $10.53    (Toll Paid Southbound and Northbound)',
  'Hill Redstone Way (M22)                       $1.71     $3.30     $4.30        $5.88     $6.91     (Toll Paid Entry Northbound and Exit Southbound)',
].join('\n');
const TBP43 = [
  '                                                Turnpike 43                           MON/FAYETTE EXPRESSWAY',
  'Toll By Plate Toll Schedule',
  'Exit 4 – Haydentown/Rubles Mill (M04)         $3.86     $6.34     $9.05     $11.89    $14.60    (Toll Paid Entry Southbound and Exit Northbound)',
  'Milepost 5 – Mainline Toll Point (M05)        $5.32     $9.05     $13.24    $17.19    $21.38    (Toll Paid Southbound and Northbound)',
  '                                              $3.86     $6.34     $9.05     $11.89    $14.60    (Toll Paid Entry Northbound and Exit Southbound)',
].join('\n');

describe('PA secondary roads: schedule parsers', () => {
  it('reads ramp and mainline rules against the road direction of rising exit numbers', () => {
    expect(parseRule('(Toll Paid Entry Southbound and Exit Northbound)', m43)).toEqual({ ramp: true, entry: 'down', exit: 'up' });
    expect(parseRule('(Toll Paid Southbound and Northbound)', m43)).toEqual({ ramp: false });
    expect(parseRule('Toll paid at Entry Westbound and Exit Eastbound', SECONDARY['376'])).toEqual({ ramp: true, entry: 'down', exit: 'up' });
    expect(() => parseRule('(Toll Paid Entry Westbound and Exit Eastbound)', m43)).toThrow(/unreadable/);
  });

  it('table rows: codes, amounts; a plate row without its label takes the E-ZPass row in the same place', () => {
    expect(tablePage(['map page', EZ43], '43')).toBe(EZ43);
    const ez = gantriesFromTable(EZ43, m43);
    expect(ez.map((g) => [g.code, g.mp, g.vals[3]])).toEqual([['M04', 4, 588], ['M05', 5, 849], ['M22', 22, 588]]);
    const tbp = gantriesFromTable(TBP43, m43, ez);
    expect(tbp.map((g) => [g.code, g.vals[3]])).toEqual([['M04', 1189], ['M05', 1719], ['M22', 1189]]);
    expect(() => gantriesFromTable(TBP43.split('\n').slice(0, 4).join('\n'), m43, ez)).toThrow(/2 rows/);
    // 2026 layout: "M4 S and M4 N"
    const old = gantriesFromTable('M4 S and M4 N    $1.65   $3.18   $4.15   $5.68   $6.67   (Toll Paid Entry Southbound and Exit Northbound)', m43);
    expect(old[0]!.code).toBe('M04');
  });

  it('2026 map pages: each label takes the row of amounts printed below it in its own column', () => {
    const w = (x: number, y: number, t: string) => `<word xMin="${x}" yMin="${y}" xMax="${x + 25}" yMax="${y + 12}">${t}</word>`;
    const row = (x: number, y: number, v: string[]) => v.map((t, i) => w(x + i * 38, y, t)).join('');
    const xml = `<page width="612">${w(30, 300, 'Exit')}${w(57, 300, '6')}${w(85, 305, '(Route')}${w(370, 300, 'Exit')}${w(397, 300, '8')}${w(425, 305, '(Route')}`
      + row(30, 400, ['$2.08', '$4.16', '$6.24', '$8.32', '$10.40']) + row(370, 400, ['$1.65', '$3.30', '$4.95', '$6.60', '$8.25']) + '</page>';
    const words = bboxPages(xml)[0]!;
    const rules = { G06: { ramp: true, entry: 'up', exit: 'down' }, G08: { ramp: true, entry: 'up', exit: 'down' } };
    const g = gantriesFromAxleMap(words, SECONDARY['66'], [[/^Exit 8 \(/, 'G08'], [/^Exit 6 \(/, 'G06']], rules);
    expect(g.map((x) => [x.code, x.vals[3]])).toEqual([['G08', 660], ['G06', 832]]);
    expect(() => gantriesFromAxleMap(words, SECONDARY['66'], [[/^Exit 6 \(/, 'G06']], rules)).toThrow(/2027 table 2/);
  });

  it('Southern Beltway 2026 map: one amount per column, the same at S3, S7 and S14', () => {
    const cols = ['2H', '5H'];
    const words = [0, 150, 300].flatMap((y) => [
      { text: '2H', x0: 100, y0: y, x1: 110 }, { text: '$2.96', x0: 95, y0: y + 12, x1: 117 },
      { text: '5H', x0: 180, y0: y, x1: 190 }, { text: '$6.78', x0: 174, y0: y + 12, x1: 196 },
    ]);
    expect(beltwayMapRates(words, cols)).toEqual([296, 678]);
    words[3] = { ...words[3]!, text: '$6.79' };
    expect(() => beltwayMapRates(words, cols)).toThrow(/column 5H/);
  });

  it('entry × exit grid: mainline points between, ramp plazas only at the ends and in their charged direction', () => {
    const g = (code: string, rule: object, five: number) => ({ code, mp: Number(code.slice(1)), rule, vals: [1, 2, 3, five, 5] });
    const gantries = [g('M04', { ramp: true, entry: 'down', exit: 'up' }, 588), g('M05', { ramp: false }, 849), g('M22', { ramp: true, entry: 'up', exit: 'down' }, 1)];
    const rates = pairGrid(['0', '4', '8', '22', '26'], { ezpass: gantries }, axleClasses);
    const five = (en: string, ex: string) => rates[en]![ex]!.ezpass![3];
    expect(five('0', '4')).toBe(588); // exit northbound at 4: ramp plaza
    expect(five('4', '0')).toBe(588); // entry southbound at 4
    expect(five('4', '8')).toBe(849); // entry northbound at 4: no ramp toll, mainline M05
    expect(five('0', '26')).toBe(849); // through: M04 and M22 are not passed
    expect(five('22', '26')).toBe(1); // entry northbound at 22
    expect(five('26', '22')).toBe(1); // exit southbound at 22
    expect(five('8', '22')).toBe(0); // passes no gantry
    expect(rates['0']!['4']!.ezpass).toEqual([1, 2, 3, 588, 5, 5]);
    expect(() => pairGrid(['4', '5'], { ezpass: gantries }, axleClasses)).toThrow(/M05 sits at interchange 5/);
  });
});

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t1g2.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const route = (k: string): Route => parseTrip(trips[k]!);
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = route(k);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const tickets = (k: string, o?: Partial<TollOptions>) =>
  match(k, o).charges.map((c) => [c.kind === 'unidentified' ? 'unidentified' : c.facility?.id, c.entry?.id, c.exit?.id, c.quote?.amount ?? null]);

// Recorded 2026-12-15 (tests/fixtures/valhalla-t1g2.json): public Valhalla truck routes, 13 ft 6 in, 80,000 lb.
describe('T1-G2 corridors (recorded Valhalla truck routes), 5 axles', () => {
  it('Toll 376, New Castle → Chippewa: W18 + E30 ($12.72 + $6.60); Toll By Plate doubles it', () => {
    expect(tickets('pa376-sb')).toEqual([['pa-beaver-valley', '15', '31', 19.32]]);
    expect(match('pa376-sb', { payment: 'plate' }).known).toBe(38.64);
  });

  it('Southern Beltway, airport → I-79: S3, S7, S14 at the 5H rate', () => {
    expect(tickets('pa576-eb')).toEqual([['pa-southern-beltway', '1', '19', 20.34]]);
    expect(match('pa576-eb', { departure: Date.parse('2027-02-01T10:00:00-05:00') }).known).toBe(21.06);
  });

  it('Amos K. Hutchinson Bypass, New Stanton → US 22: mainline M66 only', () => {
    expect(tickets('pa66-nb')).toEqual([['pa-amos-k-hutchinson', '0', '14', 12.72]]);
  });

  it('Mon/Fayette, Uniontown (15) → West Mifflin (57): M19 + M35 + M52 + M55, no ramp toll entering northbound at 15', () => {
    expect(tickets('pa43-nb')).toEqual([['pa-mon-fayette', '15', '57', 33.72]]);
    expect(match('pa43-nb', { departure: Date.parse('2027-02-01T10:00:00-05:00') }).known).toBe(34.77);
  });

  it('PA Turnpike through New Stanton and Beaver Valley: no secondary-road ticket', () => {
    const t = tickets('pa76-eb');
    expect(t.map((x) => x[0])).toEqual(['ohio-turnpike', 'pa-turnpike']);
  });
});
