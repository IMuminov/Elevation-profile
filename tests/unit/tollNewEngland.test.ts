import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allRates, chartLinks, parseChart } from '../../scripts/tolls/ops/maine-turnpike.mjs';
import { parseRates } from '../../scripts/tolls/ops/massdot-boston.mjs';
import { parseReference } from '../../scripts/tolls/ops/massdot-pike.mjs';
import { parseSchedule } from '../../scripts/tolls/ops/nh-turnpikes.mjs';
import { parsePerAxle } from '../../scripts/tolls/ops/ritba.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { Facility, TollOptions } from '../../src/tolls/types';
import type { LngLat, Route } from '../../src/types';
import { allFacilities } from './tollData';

// Part T1-C (New England). Sources read 2026-12-14: EZDriveMA "Toll Rates for Tunnels and Tobin Bridge"; RITBA FY2024
// audit ($2 / $3 per axle); Maine Turnpike toll rate charts (effective 2021-11-01).

const th = (cells: string[]) => `<tr>${cells.map((c) => `<th>${c}</th>`).join('')}</tr>`;
const td = (cells: string[]) => `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
const AX = ['3-Axle', '4-Axle', '5-Axle', '6-Axle', '7-Axle', '8-Axle', '9-Axle'];
const MA_HTML = `<h3>Toll Rates for Tunnels and Tobin Bridge</h3><p>Tolls are charged in both directions at tunnels and the Tobin.</p>
<table>${th(['', '2-Axle POV RES Program', '2-Axle POV w/Mass E-ZPass', '2-Axle POV w/Non-Mass E-ZPass', '2-Axle COV', ...AX])}
${td(['Sumner/Callahan Tunnels', '$ 0.20', '$ 1.50', '$ 1.75', '$ 2.65', '$ 2.65', '$ 3.50', '$ 4.40', '$ 5.25', '$ 6.15', '$ 7.05', '$ 7.95'])}
${td(['TWT', '$ 0.20', '$ 1.50', '$ 1.75', '$ 2.65', '$ 2.65', '$ 3.50', '$ 4.40', '$ 5.25', '$ 6.15', '$ 7.05', '$ 7.95'])}
${td(['Tobin Bridge', '$ 0.15', '$ 1.25', '$ 1.25', '$ 2.25', '$ 2.25', '$ 3.00', '$ 3.75', '$ 4.50', '$ 5.25', '$ 6.00', '$ 6.75'])}</table>
<table>${th(['', '2-Axle POV', '2-Axle COV', ...AX])}
${td(['Sumner/Callahan Tunnels', '$ 2.05', '$ 2.95', '$ 2.95', '$ 3.80', '$ 4.70', '$ 5.55', '$ 6.45', '$ 7.35', '$ 8.25'])}
${td(['TWT', '$ 2.05', '$ 2.95', '$ 2.95', '$ 3.80', '$ 4.70', '$ 5.55', '$ 6.45', '$ 7.35', '$ 8.25'])}
${td(['Tobin Bridge', '$ 1.55', '$ 2.55', '$ 2.55', '$ 3.30', '$ 4.05', '$ 4.80', '$ 5.55', '$ 6.30', '$ 7.05'])}</table>`;

describe('EZDriveMA tunnel and Tobin rate tables', () => {
  it('reads the commercial columns (2-Axle COV, 3–7 axles) of the E-ZPass and Pay By Plate tables', () => {
    const t = parseRates(MA_HTML) as Record<string, Record<string, number[]>>;
    expect(t.ezpass!.twt).toEqual([265, 265, 350, 440, 525, 615]);
    expect(t.plate!.tobin).toEqual([255, 255, 330, 405, 480, 555]);
    expect(t.plate!.tunnels![3]).toBe(470);
  });
  it('fails loudly when a column or row is missing', () => {
    expect(() => parseRates(MA_HTML.replace(/5-Axle/g, 'Five'))).toThrow(/columns changed/);
    expect(() => parseRates(MA_HTML.replace(/<td>Tobin Bridge<\/td>/g, '<td>Tobin</td>'))).toThrow(/no tobin row/);
  });
});

describe('RITBA per-axle tolls', () => {
  it('reads the audit sentence', () => {
    expect(parsePerAxle('mix of\nbill by mail customers at $3/axle and non-RI EZ Pass customers at $2/axle. Fiscal')).toEqual({ tag: 200, mail: 300 });
    expect(() => parsePerAxle('no rates here')).toThrow(/not found/);
  });
});

describe('Maine Turnpike chart parser', () => {
  const word = (x: number, y: number, t: string) => `<word xMin="${x}" yMin="${y}" xMax="${x + 10}" yMax="${y + 8}">${t}</word>`;
  const exits = ['7', '19', '25', '32', '35', '36', '42', '44', '45', '46', '47', '48', '52', '53', '63', '102', '103'];
  const header = [word(84, 224, 'Plaza'), word(107, 224, 'Mile'), word(124, 224, 'Marker'), ...exits.map((e, i) => word(190 + i * 27, 225, e))];
  const rows = exits.map((e, i) => word(60, 240 + i * 13, e));
  const cells = [word(217, 240, '3.80'), word(190 + 15 * 27, 240, '26.80'), word(190, 240 + 15 * 13, '26.80'), word(190 + 16 * 27, 240 + 16 * 13, '2.00')];
  const bbox = [word(400, 95, 'E-ZPass'), word(420, 95, 'Toll'), word(440, 95, 'Rate'), word(460, 95, 'Chart'), word(470, 95, '-'), word(480, 95, 'Class'), word(500, 95, '5'), ...header, ...rows, ...cells, word(40, 504, 'Above'), word(60, 504, 'rates'), word(80, 504, 'effective'), word(100, 504, 'November'), word(120, 504, '1,'), word(130, 504, '2021')].join('\n');
  it('places each cell under its exit and beside its entrance', () => {
    const c = parseChart(bbox);
    expect(c.title).toEqual({ pay: 'E-ZPass', cls: '5' });
    expect(c.effective).toBe('November 1, 2021');
    expect(c.rates).toEqual({ '7': { '19': 380, '102': 2680 }, '102': { '7': 2680 }, '103': { '103': 200 } });
  });
  it('prices a trip past exit 103 as the 102 pair, marked as an estimate', () => {
    const c = parseChart(bbox);
    const byClass = Object.fromEntries(['2', '3', '4', '5', '6'].map((k) => [k, c]));
    const { rates, estimated } = allRates({ ezpass: byClass, cash: byClass }) as { rates: Record<string, Record<string, { ezpass: number[] }>>; estimated: Record<string, string[]> };
    expect(rates['7']!['103']!.ezpass[3]).toBe(2680);
    expect(rates['103']!['7']!.ezpass[3]).toBe(2680);
    expect(estimated).toEqual({ '7': ['103'], '103': ['7'] });
  });
  it('finds the chart links on the toll page', () => {
    const html = ['E-ZPassRateChartAllClasses', 'CashRateChartAllClasses'].flatMap((n) => [2, 3, 4, 5, 6].map((k) => `<a href="/getattachment/abc-${k}/${n}-2025_Part${k}.pdf">x</a>`)).join('');
    expect((chartLinks(html) as Record<string, Record<string, string>>).cash!['5']).toBe('https://www.maineturnpike.com/getattachment/abc-5/CashRateChartAllClasses-2025_Part5.pdf');
  });
});

const facilities = allFacilities();
const byId = (id: string) => facilities.find((f) => f.id === id) as Facility;
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T12:00:00-05:00') };

// Recorded 2026-12-14 from the public truck router (13 ft 6 in, 80,000 lb): Jamestown → Newport over the Pell Bridge;
// South Boston → Logan Airport through the Ted Williams Tunnel; Charlestown → Chelsea over the Tobin Bridge.
const rec = JSON.parse(readFileSync('tests/fixtures/valhalla-new-england.json', 'utf8')) as Record<string, { trip: TruckTrip }>;
const routeOf = (k: string) => parseTrip(rec[k]!.trip) as Route;
const match = (r: Route, o: TollOptions = base) => matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
const summary = (r: Route, o?: TollOptions) => match(r, o).charges.map((c) => [c.kind, c.facility?.id, c.quote?.amount]);

describe('New England crossings (recorded truck routes)', () => {
  it('Newport Pell Bridge: $2.00 per axle with E-ZPass, $3.00 by mail', () => {
    expect(summary(routeOf('pell'))).toEqual([['point', 'ritba-newport-pell-bridge', 10]]);
    expect(match(routeOf('pell'), { ...base, payment: 'plate' })).toMatchObject({ known: 15, complete: true });
  });
  it('Ted Williams Tunnel toward Logan: commercial 5-axle E-ZPass $4.40, Pay By Plate $4.70', () => {
    expect(summary(routeOf('twt'))).toEqual([['point', 'massdot-ted-williams-tunnel', 4.4]]);
    expect(match(routeOf('twt'), { ...base, payment: 'cash' }).known).toBe(4.7);
  });
  it('Tobin Bridge northbound: $3.75, and the nearby tunnels are not listed', () => {
    expect(summary(routeOf('tobin'))).toEqual([['point', 'massdot-tobin-bridge', 3.75]]);
  });
});

// ---- synthetic straight carriageways through charge points (both directions are tolled) ----
const METRES_PER_DEG = 111_320;
function through(at0: LngLat, bearing: number, km = 1, step = 0.1): LngLat[] {
  const rad = (bearing * Math.PI) / 180;
  const out: LngLat[] = [];
  for (let k = -km; k <= km + 1e-9; k += step) {
    out.push([at0[0] + (k * 1000 * Math.sin(rad)) / (METRES_PER_DEG * Math.cos((at0[1] * Math.PI) / 180)), at0[1] + (k * 1000 * Math.cos(rad)) / METRES_PER_DEG]);
  }
  return out;
}
const flagged = (coords: LngLat[], names: string[], o: TollOptions = base) => matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names }], facilities, options: o, duration: 600 });

describe.each([
  ['massdot-ted-williams-tunnel', 'Ted Williams Tunnel', 4.4],
  ['massdot-sumner-callahan-tunnels', 'Sumner Tunnel', 4.4],
  ['massdot-tobin-bridge', 'Tobin Bridge', 3.75],
  ['ritba-newport-pell-bridge', 'Newport Bridge', 10],
])('%s', (id, name, amount) => {
  it('is charged once in each direction, with a hazmat warning only in the tunnels', () => {
    const f = byId(id);
    expect(f.points).toHaveLength(2);
    for (const p of f.points!) {
      const m = flagged(through(p.at, p.bearing, 0.6), [name]);
      expect(m.charges.map((c) => [c.kind, c.facility?.id, c.quote?.amount])).toEqual([['point', id, amount]]);
    }
    expect(!!f.restrictions?.hazmat).toBe(id.includes('tunnel'));
  });
});

describe('Maine Turnpike (synthetic run along the interchanges)', () => {
  const f = byId('maine-turnpike');
  const node = (id: string) => f.nodes!.find((n) => n.id === id)!.at[0]!;
  // a line through every listed interchange from York to West Gardiner, densified
  const path = (ids: string[]): LngLat[] =>
    ids.slice(1).flatMap((id, i) => {
      const [a, b] = [node(ids[i]!), node(id)];
      return Array.from({ length: 20 }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / 20, a[1] + ((b[1] - a[1]) * k) / 20] as LngLat);
    });
  const north = ['7', '19', '25', '32', '42', '52', '63', '67', '75', '86', '102'];
  it('York → West Gardiner: E-ZPass $26.80, cash $32.00', () => {
    const coords = [...path(north), node('102')];
    const run = (o: TollOptions) => matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names: ['Maine Turnpike'], exit: '102' }], facilities, options: o, duration: 3600 });
    expect(run(base).charges.map((c) => [c.kind, c.entry?.id, c.exit?.id, c.quote?.amount])).toEqual([['ticket', '7', '102', 26.8]]);
    expect(run({ ...base, payment: 'cash' }).known).toBe(32);
    expect(run({ ...base, axles: 7 }).known).toBe(30.15);
  });
  it('a trip on past exit 103 is the 102 fare, as an estimate', () => {
    const coords = [...path([...north, '103']), node('103')];
    const m = matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names: ['Maine Turnpike'] }], facilities, options: base, duration: 3600 });
    expect(m.charges.map((c) => [c.entry?.id, c.exit?.id, c.quote?.amount, c.quote?.status])).toEqual([['7', '103', 26.8, 'estimated']]);
  });
});

// ---- T1-C2: Massachusetts Turnpike gantries and the NH turnpikes (manual sources saved by the owner) ----
describe('Mass Pike five-axle reference', () => {
  const rows: Array<[string, string, string, string]> = [
    ['Lee', '3 and 10', '1.00', '1.30'], ['Blandford', '10 and 41', '3.85', '4.15'], ['Westfield', '41 and 45', '1.15', '1.45'],
    ['Ludlow', '54 and 63', '1.75', '2.05'], ['Warren', '63 and 78', '2.00', '2.30'], ['Charlton', '78 and 90', '1.95', '2.25'],
    ['Hopkinton', '96 and 106', '1.65', '1.95'], ['Southborough', '106 and 111', '0.65', '0.95'], ['Framingham', '111 and 117', '0.70', '1.00'],
    ['Weston', '117 and 123', '0.85', '1.15'], ['Newtonville', '125 and 127', '1.85', '2.15'], ['Brighton', '127 and 131', '3.30', '3.60'],
    ['Allston', '131 and 133', '1.85', '2.15'], ['Ted Williams Tunnel', '135 and 137', '4.40', '4.70'],
  ];
  const text = (r = rows, total = '26.95') =>
    `  New York line to Logan through the Ted Williams Tunnel        3 - 137     $${total}    $31.15\n\fI-90 toll by gantry\n` +
    r.map(([n, b, e, p]) => `  ${n.padEnd(40)}${b.padEnd(16)}$${e}       $${p}`).join('\n') +
    '\nBilling\n';
  it('reads every gantry and checks the sum against the 3 - 137 trip', () => {
    const p = parseReference(text()) as { gantries: Record<string, { ezpass: number; plate: number }> };
    expect(p.gantries.Brighton).toEqual({ ezpass: 330, plate: 360 });
    expect(() => parseReference(text(rows, '26.90'))).toThrow(/add up/);
    expect(() => parseReference(text(rows.slice(1)))).toThrow(/gantries changed/);
  });
});

describe('NH toll rate schedule', () => {
  const twelve = (v: number) => Array.from({ length: 12 }, (_, i) => (v + i * 0.5).toFixed(2)).join('  ');
  const names = ['Hooksett Main', 'Hooksett Ramp', 'Bedford Main', 'Merrimack Industrial', 'Hampton Main', 'Hampton Side', 'Dover Toll', 'Rochester Toll'];
  const doc =
    'EFFECTIVE January 1, 2020\n' +
    names.map((n) => `  ${n}   Cash Fare   ${twelve(1)}\n  I-93   E-ZPass Fare   ${twelve(0.7)}\n`).join('') +
    'Note: E-ZPass fare is for NH E-ZPass account holders only.';
  it('reads 12 classes of cash and E-ZPass fares per plaza', () => {
    const s = parseSchedule(doc) as { effective: string; plazas: Record<string, { cash: Record<string, number>; ezpass: Record<string, number> }> };
    expect(s.effective).toBe('January 1, 2020');
    expect(s.plazas['Hampton Main']!.cash['8']).toBe(450);
    expect(s.plazas['Dover Toll']!.ezpass['12']).toBe(620);
    expect(() => parseSchedule(doc.replace('Rochester Toll', 'Rochester'))).toThrow(/no Rochester Toll/);
  });
});

// Recorded 2026-12-14 (13 ft 6 in, 80,000 lb): Sturbridge (I-84) → Weston on I-90, and its alternate joining at exit 90;
// Seabrook → Portsmouth on I-95 through the Hampton plaza.
const rec2 = JSON.parse(readFileSync('tests/fixtures/valhalla-ma-nh.json', 'utf8')) as Record<string, { trip: TruckTrip }>;
const r2 = (k: string) => parseTrip(rec2[k]!.trip) as Route;
describe('Mass Pike and NH (recorded truck routes)', () => {
  it('Sturbridge → Weston passes five gantries: $5.80 E-ZPass, $7.30 by plate (reference: 78 → 123)', () => {
    expect(match(r2('pike')).charges.map((c) => [c.facility?.id, c.point?.id])).toEqual(
      ['083', '104', '109', '113', '120'].map((z) => ['massdot-turnpike', `ma-pike-${z}`]),
    );
    expect(match(r2('pike')).known).toBeCloseTo(5.8, 6);
    expect(match(r2('pike'), { ...base, payment: 'plate' }).known).toBeCloseTo(7.3, 6);
    expect(match(r2('pike-alt')).known).toBeCloseTo(3.85, 6); // 90 → 123
  });
  it('other axle counts are not in the reference: rate unavailable', () => {
    expect(match(r2('pike'), { ...base, axles: 6 })).toMatchObject({ complete: false });
  });
  it('Hampton northbound: NH E-ZPass $4.95, any other payment the cash fare $5.50', () => {
    expect(summary(r2('hampton'), { ...base, agency: 'NH' })).toEqual([['point', 'nh-blue-star-turnpike', 4.95]]);
    expect(match(r2('hampton')).known).toBe(5.5);
    expect(match(r2('hampton'), { ...base, payment: 'plate' }).known).toBe(5.5);
  });
  it('from 2027-01-01 (new NH law, schedule not loaded) the Hampton toll is unavailable, not estimated', () => {
    const m = match(r2('hampton'), { ...base, departure: Date.parse('2027-01-05T12:00:00-05:00') });
    expect(m.charges.map((c) => [c.facility?.id, c.quote?.amount])).toEqual([['nh-blue-star-turnpike', null]]);
    expect(m.complete).toBe(false);
  });
});
