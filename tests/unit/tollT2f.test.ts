import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkPage } from '../../scripts/tolls/ops/riverlink.mjs';
import { bandsOf, parseTnb, parseTimed, timedRates } from '../../scripts/tolls/ops/wsdot.mjs';
import { parsePage as parseMackinac } from '../../scripts/tolls/ops/mackinac.mjs';
import { parsePage as parseBog } from '../../scripts/tolls/ops/bridge-of-the-gods.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const tr = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;

describe('WSDOT page parsing', () => {
  it('reads time bands, splitting a band over midnight', () => {
    expect(bandsOf('7 a.m. to 10 a.m.')).toEqual([[420, 600]]);
    expect(bandsOf('11 p.m. to 12 a.m.')).toEqual([[1380, 1440]]);
    expect(bandsOf('11 p.m. to 6 a.m.')).toEqual([[1380, 1440], [0, 360]]);
    expect(bandsOf('all day')).toEqual([[0, 1440]]);
  });
  it('Tacoma Narrows: three columns, six or more axles cover 7', () => {
    const rows = [
      ['Two (includes motorcycles)', '$4.50', '$5.50', '$6.50'],
      ['Three', '$6.75', '$8.25', '$9.75'],
      ['Four', '$9', '$11', '$13'],
      ['Five', '$11.25', '$13.75', '$16.25'],
      ['Six or more', '$13.50', '$16.50', '$19.50'],
    ];
    const html = `<p>Tolls are only collected for trips headed to Tacoma, and toll rates are fixed</p><table>${rows.map(tr).join('')}</table>`;
    const t = parseTnb(html);
    expect(t.gtg).toEqual([450, 675, 900, 1125, 1350, 1350]);
    expect(t.booth[3]).toBe(1375);
    expect(t.mail[3]).toBe(1625);
  });
  it('SR 99: Pay By Mail must be Good To Go! + $1 per axle; the known $8.80 misprint is corrected', () => {
    const money = (x: number) => `$${x.toFixed(2)}`;
    const heavy = (n: number, word: string) =>
      `<p>${word}-axle vehicle toll rates</p><table>` +
      tr(['6 a.m. to 7 a.m.', '$3.90', n === 5 ? '$8.80' : money(3.9 + n)]) +
      tr(['7 a.m. to 6 p.m.', '$7.00', money(7 + n)]) +
      tr(['6 p.m. to 11 p.m.', '$3.90', money(3.9 + n)]) +
      tr(['11 p.m. to 6 a.m.', '$3.15', money(3.15 + n)]) +
      tr(['Weekends, holidays (all day)', '$3.15', money(3.15 + n)]) +
      '</table>';
    const html = [
      '<p>Tolls are collected in both directions as you exit the tunnel.</p><p>Weekday toll rates (Monday through Friday)</p><table>',
      tr(['11 p.m. to 6 a.m.', '$1.25', '$3.25']),
      tr(['6 a.m. to 7 a.m.', '$1.55', '$3.55']),
      tr(['7 a.m. to 6 p.m.', '$2.80', '$4.80']),
      tr(['6 p.m. to 11 p.m.', '$1.55', '$3.55']),
      '</table><p>Weekend toll rates</p><table>',
      tr(['All day', '$1.25', '$3.25']),
      '</table><p>Multi-axle toll rates</p>',
      ...['Three', 'Four', 'Five', 'Six'].map((w, k) => heavy(k + 3, w)),
      '<p>Related links</p>',
    ].join('');
    const r = timedRates(parseTimed(html, 'sr99'), 'sr99');
    expect(r.cols['mail-wd-0600']![3]).toBe(890);
    expect(r.fixes).toHaveLength(1);
    expect(r.cols['gtg-we-0000']![3]).toBe(315);
    expect(() => timedRates(parseTimed(html.replace('$8.80', '$8.70'), 'sr99'), 'sr99')).toThrow(/Pay By Mail 870/);
  });
});

describe('Mackinac, Bridge of the Gods and RiverLink pages', () => {
  it('Mackinac: per-axle rate of "All Others" (tractor trailers)', () => {
    const html = '<p>All Others – $5.00 per axle</p><p>Vehicles not meeting passenger vehicle characteristics including but not limited to tractor trailers, buses</p>';
    expect(parseMackinac(html)).toBe(500);
  });
  it('Bridge of the Gods: Class 2–7 rows; fails if the 80,000 lb limit changes', () => {
    const rows = [2, 3, 4, 5, 6, 7].map((n) => tr([`Class ${n}`, `${n}-axle Trucks`, `$${4 * n}.00`, `$${3 * n}.25`])).join('');
    const html = `<table>${rows}</table><table>${tr(['Max Weight', '80,000 lb'])}</table>`;
    expect(parseBog(html).cash[3]).toBe(2000);
    expect(parseBog(html).breezeby[3]).toBe(1525);
    expect(() => parseBog(html.replace('80,000', '60,000'))).toThrow(/weight limit/);
  });
  it('RiverLink: fails when the rate card image changes', () => {
    expect(() => checkPage('<img src="/RL-TollRateCard-2026Update_Disclaimer.png">')).not.toThrow();
    expect(() => checkPage('<img src="/RL-TollRateCard-2027Update.png">')).toThrow(/rate card/);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-t2f.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'e-zpass', agency: 'other', departure: Date.parse('2026-12-15T08:00:00-08:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2f.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'ticket' ? `${c.facility?.id} ${c.entry?.id}→${c.exit?.id}` : c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};
const GTG = { transponder: 'good-to-go' } as const;
const TNB = 'Tacoma Narrows Bridge (eastbound, to Tacoma)';
const SR520 = 'SR 520 bridge, Medina toll gantry (westbound)';

describe('T2-F (recorded Valhalla truck routes)', () => {
  it('Tacoma Narrows: eastbound only; E-ZPass is not read (Pay By Mail), Good To Go! pays the pass rate', () => {
    expect(priced('tnb-eb')).toEqual([[TNB, 16.25]]);
    expect(priced('tnb-eb', GTG)).toEqual([[TNB, 11.25]]);
    expect(priced('tnb-eb', { payment: 'cash' })).toEqual([[TNB, 13.75]]);
    expect(priced('tnb-wb')).toEqual([]);
  });
  it('SR 520 westbound: weekday 7–10 a.m. and Saturday midday', () => {
    expect(priced('sr520-wb', GTG)).toEqual([[SR520, 12.25]]);
    expect(priced('sr520-wb', { ...GTG, departure: Date.parse('2026-12-19T12:00:00-08:00') })).toEqual([[SR520, 7.4]]);
  });
  it('SR 99 tunnel: charged at the exit portal in each direction', () => {
    expect(priced('sr99-nb', GTG)).toEqual([['SR 99 tunnel, north portal toll gantry (northbound)', 4.65]]);
    expect(priced('sr99-sb', { departure: Date.parse('2026-12-15T16:00:00-08:00') })).toEqual([['SR 99 tunnel, south portal toll gantry (southbound)', 12]]);
  });
  it('Mackinac Bridge northbound: $5 per axle', () => {
    expect(priced('mackinac-nb')).toEqual([['Mackinac Bridge toll plaza (northbound)', 25]]);
  });
  it('RiverLink: Kennedy southbound, Lincoln northbound, Lewis and Clark (E-ZPass = transponder rate)', () => {
    expect(priced('rl-sb')).toEqual([['John F. Kennedy Memorial Bridge (I-65 southbound)', 13.84]]);
    expect(priced('rl-nb', { payment: 'plate' })).toEqual([['Abraham Lincoln Bridge (I-65 northbound)', 16.62]]);
    expect(priced('lc-sb')).toEqual([['Lewis and Clark Bridge', 13.84]]);
  });
  it('Lake Pontchartrain Causeway: southbound at the North Shore plaza (E-ZPass not read: cash), northbound free', () => {
    expect(priced('cw-sb')).toEqual([['Causeway North Shore toll plaza (southbound)', 26]]);
    expect(priced('cw-nb')).toEqual([]);
  });
  it('LA 1 at Leeville southbound: Class 3, Toll-by-Plate for E-ZPass, GeauxPass rate with a GeauxPass', () => {
    expect(priced('la1-sb')).toEqual([['LA 1 Leeville toll gantry (southbound)', 21.9]]);
    expect(priced('la1-sb', { transponder: 'geauxpass' })).toEqual([['LA 1 Leeville toll gantry (southbound)', 21]]);
  });
});
