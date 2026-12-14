import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allRates, parseCalculator } from '../../scripts/tolls/ops/atlantic-city-expressway.mjs';
import { parseSheet } from '../../scripts/tolls/ops/garden-state-parkway.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import { quote } from '../../src/tolls/tariff';
import type { Facility, TollOptions } from '../../src/tolls/types';
import type { LngLat, Route } from '../../src/types';
import { allFacilities } from './tollData';

// Part T1-D3: Garden State Parkway (NJTA), NJ 495, Atlantic City Expressway (SJTA). Official sources read 2026-12-14.

// ---- Garden State Parkway schedule rows (pdftotext -layout of the 2026 sheets; spacing shortened) ----
const CASH = `   TOLL PLAZA / RAMP     Class 2  Class 3
        *Raritan SB    125.4      $2.40    $4.75   $6.70   $9.10   $11.25   $13.40   $2.85   $4.05
               Toms River     84.7      $1.20    $2.40   $3.35   $4.55   $5.65   $6.70   $1.45   $2.05
                    Brick   93.0        NE, SX     $0.90  $1.60  $2.45  $3.15  $4.10  $4.90  $1.00  $1.50
    Sayreville (EZP Only) 125.0 SX $2.40 $4.75 $6.70 $9.10 $11.25 $13.40 $2.85 $4.05
* Heavy Trucks registered 10,000 lbs or more (6 tires or 3-or-more-axles) prohibited north of Interchange 105.`;
const OFFPEAK = `        *Raritan SB    125.4      $2.54            $3.80
               Toms River     84.7    $2.12   $3.17   $4.21   $5.26   $6.31   $1.27   $1.90`;
const letters = (i: number) => String.fromCharCode(65 + Math.floor(i / 26), 97 + (i % 26));
const pad = (s: string, n: number) => s + Array.from({ length: n }, (_, i) => `\n   Plaza ${letters(i)}  ${(i + 1).toFixed(1)}   $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00`).join('');

describe('Garden State Parkway schedule parser', () => {
  it('reads classes 2–6 per plaza; ramps and starred plazas included', () => {
    const t = parseSheet(pad(CASH, 30), 'cash') as Record<string, Record<number, number | null>>;
    expect(t['Toms River']).toEqual({ 2: 240, 3: 335, 4: 455, 5: 565, 6: 670 });
    expect(t['*Raritan SB']![5]).toBe(1125);
    expect(t.Brick![5]).toBe(410);
    expect(t['Sayreville (EZP Only)']![5]).toBe(1125);
  });
  it('the off-peak sheet: trucks priced south of 105, bus amounts only at the starred plazas', () => {
    const rows = OFFPEAK + Array.from({ length: 30 }, (_, i) => `\n   Plaza ${letters(i)}  ${(i + 1).toFixed(1)}  $1.00 $1.00 $1.00 $1.00 $1.00 $1.00 $1.00`).join('');
    const t = parseSheet(rows, 'offpeak') as Record<string, Record<number, number | null>>;
    expect(t['Toms River']![5]).toBe(526);
    expect(t['*Raritan SB']).toEqual({ 2: null, 3: null, 4: null, 5: null, 6: null });
  });
  it('fails loudly on a changed row layout or a short sheet', () => {
    expect(() => parseSheet(pad(CASH.replace('$11.25   $13.40', '$11.25'), 30), 'cash')).toThrow(/unexpected row/);
    expect(() => parseSheet(CASH, 'cash')).toThrow(/plaza rows/);
  });
});

// ---- Atlantic City Expressway: the calculator data embedded in sjta.com/all-electronic-tolling (shortened) ----
const group = (name: string, ez: number[], plate: number[] | string, ace: number[]) => {
  const obj = (v: number[]) => `{ class2: ${v[0]}, limo: ${v[1]}, class17: ${v[1]}, class3: ${v[2]}, class4: ${v[3]}, class5: ${v[4]}, }`;
  return `const ${name} = Object.freeze({ ezPass: ${obj(ez)}, plate: ${typeof plate === 'string' ? plate : obj(plate)}, ace: ${obj(ace)} });`;
};
const PAGE = `<script>
    const TOLL_CLASS = Object.freeze({ class5: "Class 5 (5+-axle)" });
    ${group('TOLL_RATE_1', [1.49, 2.72, 3.8, 4.98, 6.22], [2.98, 5.45, 7.6, 9.97, 12.43], [1.02, 2.45, 3.43, 4.49, 5.6])}
    ${group('TOLL_RATE_2', [9, 9, 9, 9, 9], [5.96, 10.9, 15.2, 19.94, 24.86], [9, 9, 9, 9, 9])}
    ${group('TOLL_RATE_4', [6.49, 10.04, 14.57, 19.57, 24.31], [12.98, 20.09, 29.15, 39.15, 48.62], [4.22, 9.05, 13.13, 17.62, 21.89])}
    ${group('TOLL_RATE_6', [0.82, 1.2, 1.77, 2.39, 2.97], [1.64, 2.4, 3.53, 4.78, 5.93], [0.49, 1.08, 1.59, 2.15, 2.67])}
    const TOLL_RATES = Object.freeze({
      "EXIT_0": { "4":{ rates: TOLL_RATE_1 }, "7N":{ rates: TOLL_RATE_1 }, "7S":{ rates: TOLL_RATE_2 }, "44":{ rates: TOLL_RATE_4 } },
      "EXIT_4": { "0":{ rates: TOLL_RATE_1 } },
      "EXIT_5": { "0":{ rates: TOLL_RATE_1 } },
      "EXIT_7": { "0":{ rates: TOLL_RATE_1 } },
      "EXIT_9": { "0":{ rates: TOLL_RATE_1 } },
      "EXIT_12": { "0":{ rates: TOLL_RATE_1 } },
      "EXIT_17": { "0":{ rates: TOLL_RATE_4 } },
      "EXIT_28": { "0":{ rates: TOLL_RATE_4 } },
      "EXIT_38": { "41":{ rates: TOLL_RATE_6 } },
      "EXIT_41": { "44":{ rates: TOLL_RATE_6 } },
      "EXIT_44": { "0":{ rates: TOLL_RATE_4 }, "41":{ rates: TOLL_RATE_6 } }
    });
    const ACE_TOLLS = Object.freeze({});
</script>`;

describe('Atlantic City Expressway calculator parser', () => {
  type Parsed = { groups: Record<string, Record<string, Record<string, number>>>; pairs: Record<string, Record<string, string>> };
  type Rates = { rates: Record<string, Record<string, Record<string, number[]>>>; estimated: Record<string, string[]> };
  it('reads the rate groups and the entry → exit table as text', () => {
    const p = parseCalculator(PAGE) as Parsed;
    expect(p.groups.TOLL_RATE_4!.ezPass!.class5).toBe(24.31);
    expect(p.pairs['44']!['0']).toBe('TOLL_RATE_4');
    expect(p.pairs['0']!['7S']).toBe('TOLL_RATE_2');
  });
  it('Class 17 for 2 axles, Class 5 for 5 or more; exit 7 = 7N, marked estimated where 7S differs', () => {
    const { rates, estimated } = allRates(parseCalculator(PAGE)) as Rates;
    expect(rates['44']!['0']!.ezpass).toEqual([1004, 1457, 1957, 2431, 2431, 2431]);
    expect(rates['44']!['0']!.plate![3]).toBe(4862);
    expect(rates['0']!['7']!.plate![3]).toBe(1243);
    expect(rates['0']!['7S']).toBeUndefined();
    expect(estimated).toEqual({ '0': ['7'] });
  });
  it('resolves a column shared with another group', () => {
    const page = PAGE.replace(/plate: \{ class2: 5\.96[^}]*\}/, 'plate: TOLL_RATE_1.plate');
    expect((parseCalculator(page) as Parsed).groups.TOLL_RATE_2!.plate!.class5).toBe(12.43);
  });
  it('fails loudly when the table or a class is missing', () => {
    expect(() => parseCalculator('<p>no calculator</p>')).toThrow(/rate groups/);
    expect(() => parseCalculator(PAGE.replace('const TOLL_RATES', 'const RATES'))).toThrow(/TOLL_RATES/);
    expect(() => parseCalculator(PAGE.replaceAll('class5: 2.97', 'class6: 2.97'))).toThrow(/class5 missing/);
  });
});

// ---- tariffs from the generated region files ----
const facilities = allFacilities();
const byId = (id: string): Facility => facilities.find((f) => f.id === id)!;
const TUE_NOON = '2026-12-15T12:00:00-05:00';
const TUE_8AM = '2026-12-15T08:00:00-05:00';
const at = (iso: string, extra: Partial<TollOptions> = {}): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'NJ', departure: Date.parse(iso), ...extra });

describe('Garden State Parkway tariff (5 axles)', () => {
  const gsp = byId('gsp');
  const p = (id: string, o: TollOptions) => quote(gsp, id, '*', o, o.departure);
  it('covers FHWA 154; north of Interchange 105 is trucks-prohibited', () => {
    expect(gsp.status).toBe('verified');
    expect(gsp.fhwaIds).toEqual([154]);
    expect(byId('gsp-north').status).toBe('trucks-prohibited');
    expect(p('asbury-park-nb', at(TUE_NOON)).status).toBe('verified');
  });
  it('NJ E-ZPass off-peak, E-ZPass peak, other issuers peak, plate and cash the cash rate', () => {
    expect(p('barnegat-sb', at(TUE_NOON)).amount).toBe(10.51);
    expect(p('barnegat-sb', at(TUE_8AM)).amount).toBe(11.07);
    expect(p('barnegat-sb', at('2026-12-19T12:00:00-05:00')).amount).toBe(11.07); // Saturday: peak all day
    expect(p('barnegat-sb', at(TUE_NOON, { agency: 'other' })).amount).toBe(11.07);
    expect(p('barnegat-sb', at(TUE_NOON, { payment: 'plate' })).amount).toBe(11.25);
    expect(p('toms-river-sb', at(TUE_NOON, { payment: 'cash' })).amount).toBe(5.65);
    expect(p('wildwood-a', at(TUE_NOON)).amount).toBe(3.72);
  });
  it('7 axles pay class 6', () => {
    expect(p('cape-may-nb', at(TUE_8AM, { axles: 7 })).amount).toBe(13.27);
  });
});

describe('NJ 495 (FHWA 153)', () => {
  it('is covered by the Turnpike ticket (no plaza of its own)', () => {
    expect(byId('nj-turnpike').fhwaIds).toContain(153);
  });
});

describe('Atlantic City Expressway tariff (5 axles)', () => {
  const ace = byId('atlantic-city-expressway');
  const p = (en: string, ex: string, o: TollOptions) => quote(ace, en, ex, o, o.departure);
  it('E-ZPass from any issuer, Toll By Plate for plate and cash', () => {
    expect(p('44', '0', at(TUE_NOON, { agency: 'other' })).amount).toBe(24.31);
    expect(p('44', '0', at(TUE_NOON, { payment: 'plate' })).amount).toBe(48.62);
    expect(p('44', '0', at(TUE_NOON, { payment: 'cash' })).amount).toBe(48.62);
    expect(p('7', '17', at(TUE_NOON)).amount).toBe(18.09);
  });
  it('Atlantic City → exit 7 by plate is an estimate (7N and 7S differ)', () => {
    expect(p('0', '7', at(TUE_NOON, { payment: 'plate' })).status).toBe('estimated');
  });
});

// ---- route checks: recorded 2026-12-14 from the public truck router (13 ft 6 in, 80,000 lb) ----
const route = (f: string) => parseTrip((JSON.parse(readFileSync(`tests/fixtures/${f}`, 'utf8')) as { trip: TruckTrip }).trip) as Route;
const match = (r: Route, o: TollOptions) => matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });

describe('recorded truck routes', () => {
  it('Turnersville (NJ 42) → Atlantic City: one ACE ticket, exit 44 → 0, $24.31 E-ZPass, nothing unidentified', () => {
    const m = match(route('valhalla-ace.json'), at(TUE_NOON));
    expect(m.charges.map((c) => [c.kind, c.facility?.id, c.entry?.id, c.exit?.id, c.quote?.amount])).toEqual([
      ['ticket', 'atlantic-city-expressway', '44', '0', 24.31],
    ]);
  });
  it('Mays Landing → Toms River on the Parkway: New Gretna northbound only ($10.51 off-peak, $11.07 peak)', () => {
    const r = route('valhalla-gsp.json');
    const c = (iso: string) => match(r, at(iso)).charges.map((x) => [x.kind, x.point?.id, x.quote?.amount]);
    expect(c(TUE_NOON)).toEqual([['point', 'new-gretna-nb', 10.51]]);
    expect(c(TUE_8AM)).toEqual([['point', 'new-gretna-nb', 11.07]]);
  });
});

// ---- synthetic: the prohibited northern Parkway ----
const METRES_PER_DEG = 111_320;
function through(p: LngLat, bearing: number, km = 1, step = 0.1): LngLat[] {
  const rad = (bearing * Math.PI) / 180;
  const out: LngLat[] = [];
  for (let k = -km; k <= km + 1e-9; k += step) {
    out.push([p[0] + (k * 1000 * Math.sin(rad)) / (METRES_PER_DEG * Math.cos((p[1] * Math.PI) / 180)), p[1] + (k * 1000 * Math.cos(rad)) / METRES_PER_DEG]);
  }
  return out;
}

describe('Garden State Parkway north of Interchange 105', () => {
  it.each([0, 1])('a truck through the Raritan barrier (direction %i) gets "Trucks not allowed", not a price', (i) => {
    const pt = byId('gsp-north').points![i]!;
    const coords = through(pt.at, pt.bearing);
    const m = matchTolls({ coords, runs: [{ from: 0, to: coords.length - 1, names: ['Garden State Parkway'] }], facilities, options: at(TUE_NOON), duration: 600 });
    const mine = m.charges.filter((c) => c.facility?.id === 'gsp-north');
    expect(mine.map((c) => [c.kind, c.quote?.status, c.quote?.amount])).toEqual([['point', 'prohibited', null]]);
  });
});
