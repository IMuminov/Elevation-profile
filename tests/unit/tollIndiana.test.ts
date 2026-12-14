import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allRates, estimateCents, parseRates } from '../../scripts/tolls/ops/indiana.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import { quote } from '../../src/tolls/tariff';
import type { Facility, TollOptions } from '../../src/tolls/types';
import type { Route } from '../../src/types';
import { allFacilities } from './tollData';

// Indiana Toll Road (Part T1-B2). Rates: the operator's "Public Notice: Toll Rates" page (effective 2027-01-01), saved by
// the owner on 2026-12-14 as PDF; this is its text (pdftotext -layout), classes 2–7.
const block = (n: number, cash: [string, string, string], etc: [string, string, string]) => `
    Class ${n}
    Cash

        Westpoint*: $${cash[0]}
        Portage – Eastpoint*: $${cash[1]}
        Through: $${cash[2]}

    ETC
:
      Westpoint*: $${etc[0]}
      Portage – Eastpoint*: $${etc[1]}
      Through: $${etc[2]}
`;
const PAGE = `    Public Notice: Toll Rates
    The following toll rates are effective January 1, 2027.
    Subject to change until January 1, 2027.
${block(2, ['4.90', '12.50', '17.40'], ['4.91', '12.53', '17.44'])}${block(3, ['3.00', '31.60', '34.60'], ['2.98', '31.60', '34.58'])}${block(4, ['4.00', '68.10', '72.10'], ['4.01', '68.09', '72.10'])}${block(5, ['5.30', '88.80', '94.10'], ['5.33', '88.82', '94.15'])}${block(6, ['6.10', '104.20', '110.30'], ['6.15', '104.21', '110.36'])}${block(7, ['11.70', '193.50', '205.20'], ['11.72', '193.49', '205.21'])}
    * The rates set forth above reflect the price paid for the full length of travel in a given
    segment of the Indiana Toll Road.`;

describe('Indiana rate page parser', () => {
  it('reads the effective date and the three totals per class and column', () => {
    const p = parseRates(PAGE) as { effective: string; classes: Record<number, Record<string, Record<string, number>>> };
    expect(p.effective).toBe('2027-01-01');
    expect(p.classes[5]!.etc).toEqual({ westpoint: 533, portage: 8882, through: 9415 });
    expect(p.classes[5]!.cash!.through).toBe(9410);
    expect(p.classes[7]!.etc!.through).toBe(20521);
  });
  it('IL ↔ OH is the published Through; every other pair is an estimate, both directions', () => {
    const { rates, estimated } = allRates(parseRates(PAGE)) as {
      rates: Record<string, Record<string, Record<string, number[]>>>;
      estimated: Record<string, string[]>;
    };
    expect(rates.IL!.OH!.etc).toEqual([1744, 3458, 7210, 9415, 11036, 20521]);
    expect(rates.OH!.IL!.cash![3]).toBe(9410);
    expect(estimated.IL).not.toContain('OH');
    expect(estimated.IL).toContain('153');
    expect(estimated['21']).toContain('OH');
    expect(rates['21']!.OH!.etc).toEqual(rates.OH!['21']!.etc);
  });
  it('estimates: Westpoint when its barrier is passed, miles pro-rated otherwise, never $0', () => {
    const seg = { westpoint: 533, portage: 8882 }; // class 5 ETC
    expect(estimateCents(seg, 'IL', 'OH')).toBe(9415); // the full length is exact
    expect(estimateCents(seg, '0', '3')).toBe(533); // passes the Westpoint barrier
    expect(estimateCents(seg, '21', 'OH')).toBe(Math.round((533 * 3) / 24 + 8882)); // ramp share + the full ticket section
    expect(estimateCents(seg, '49', '121')).toBe(Math.round((8882 * 72) / 129));
    expect(estimateCents(seg, 'IL', '0')).toBeGreaterThan(0);
  });
  it('fails loudly on a missing date, class or segment, or a Through that is not the sum', () => {
    expect(() => parseRates(PAGE.replace('effective January 1, 2027', 'effective soon'))).toThrow(/effective/);
    expect(() => parseRates(PAGE.replace('Class 6', 'Klasse 6'))).toThrow(/no Class 6/);
    expect(() => parseRates(PAGE.replace('Through: $94.15', 'Thru: $94.15'))).toThrow(/Class 5 ETC has no through/);
    expect(() => parseRates(PAGE.replace('$94.15', '$94.16'))).toThrow(/≠ Through/);
  });
});

const facilities = allFacilities();
const itr = facilities.find((f) => f.id === 'indiana-toll-road') as Facility;
const at = (iso: string, extra: Partial<TollOptions> = {}): TollOptions => ({ axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse(iso), ...extra });
const FEB = '2027-02-01T10:00:00-06:00';

describe('Indiana Toll Road tariff', () => {
  const price = (o: TollOptions, en = 'IL', ex = 'OH') => quote(itr, en, ex, o, o.departure);
  it('5 axles, full length: E-ZPass (ETC) $94.15, cash $94.10; 7 axles $205.21', () => {
    expect(price(at(FEB)).amount).toBe(94.15);
    expect(price(at(FEB, { payment: 'cash' }), 'OH', 'IL').amount).toBe(94.1);
    expect(price(at(FEB, { axles: 7 })).amount).toBe(205.21);
  });
  it('no plate rate; a partial trip is an estimate; December 2026 gets the 2027 rates as an estimate', () => {
    expect(price(at(FEB, { payment: 'plate' })).status).toBe('unavailable');
    expect(price(at(FEB), '21', 'OH')).toMatchObject({ amount: 89.49, status: 'estimated' });
    expect(price(at(FEB), '21', 'OH').reason).toMatch(/pro-rated by miles/);
    expect(price(at('2026-12-20T10:00:00-06:00'))).toMatchObject({ amount: 94.15, status: 'estimated' });
  });
});

// Recorded 2026-12-14 from the public truck router (13 ft 6 in, 80,000 lb), Chicago → Ohio Turnpike past the state line.
// trip: the router's own choice, I-94/I-80 onto the Toll Road at exit 21 (a partial trip);
// alternates[0]: forced over the Chicago Skyway with a pass-through point (the full length).
const d = JSON.parse(readFileSync('tests/fixtures/valhalla-indiana.json', 'utf8')) as { trip: TruckTrip; alternates: Array<{ trip: TruckTrip }> };
const [viaI80, viaSkyway] = [d.trip, d.alternates[0]!.trip].map(parseTrip) as [Route, Route];
const match = (r: Route, o: TollOptions) => matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });
const mine = (r: Route, o: TollOptions) => match(r, o).charges.filter((c) => c.facility?.id === 'indiana-toll-road');

describe('Indiana Toll Road (recorded Valhalla truck routes)', () => {
  it('Skyway → Ohio Turnpike: one ticket, Illinois line → Ohio line, $94.15', () => {
    const c = mine(viaSkyway, at(FEB));
    expect(c.map((x) => [x.entry?.id, x.exit?.id, x.quote?.amount])).toEqual([['IL', 'OH', 94.15]]);
  });
  it('I-80/94 at exit 21 → Ohio: a partial trip, priced as an estimate (≈ $89.49)', () => {
    const m = match(viaI80, at(FEB));
    const c = m.charges.filter((x) => x.facility?.id === 'indiana-toll-road');
    expect(c.map((x) => [x.entry?.id, x.exit?.id, x.quote?.status, x.quote?.amount])).toEqual([['21', 'OH', 'estimated', 89.49]]);
    expect(m.estimated).toBeGreaterThanOrEqual(1);
  });
});
