import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isPeak, quote, versionAt } from '../../src/tolls/tariff';
import type { Facility, TariffRegion, TollOptions } from '../../src/tolls/types';

// The generated regional file, built from the official tariffs by scripts/tolls/build.mjs.
const region = JSON.parse(
  readFileSync(
    `public/tolls/${(JSON.parse(readFileSync('public/tolls/index.json', 'utf8')) as { regions: { file: string }[] }).regions[0]!.file}`,
    'utf8',
  ),
) as TariffRegion;
const fac = (id: string) => region.facilities.find((f) => f.id === id)!;

const WED_PEAK = Date.parse('2026-12-09T08:00:00-05:00');
const WED_OFF = Date.parse('2026-12-09T10:00:00-05:00');
const SAT_OFF_CLOCK = Date.parse('2026-12-12T10:00:00-05:00');
const opts = (o: Partial<TollOptions> = {}): TollOptions => ({
  axles: 5,
  payment: 'ezpass',
  agency: 'other',
  departure: WED_OFF,
  ...o,
});
const amount = (f: Facility, a: string, b: string, o: Partial<TollOptions> = {}, t = WED_OFF) =>
  quote(f, a, b, opts(o), t).amount;

describe('Ohio Turnpike later schedules (parsed from the official PDFs)', () => {
  const ohio = () => fac('ohio-turnpike');
  const JAN_2027 = Date.parse('2027-02-01T10:00:00-05:00');
  const JAN_2028 = Date.parse('2028-02-01T10:00:00-05:00');
  it('2027: Swanton 49 → Newton Falls 211, class 5 E-ZPass $43.75 (2026: $42.50)', () => {
    expect(amount(ohio(), '49', '211', {}, JAN_2027)).toBe(43.75);
    expect(amount(ohio(), '49', '211', {}, WED_OFF)).toBe(42.5);
  });
  it('2028 rates are in force from 2028-01-01', () => {
    expect(amount(ohio(), '49', '211', {}, JAN_2028)).toBe(45);
  });
  it('2029 is not priced', () => {
    expect(quote(ohio(), '49', '211', opts(), Date.parse('2029-02-01T10:00:00-05:00'))).toMatchObject({
      amount: null,
      status: 'expired',
    });
  });
});

describe('official tariff examples', () => {
  it('NJ Turnpike 14 → 14C, class 5: peak $14.29, NJ E-ZPass off-peak $13.58, cash $15.70', () => {
    const nj = fac('nj-turnpike');
    expect(amount(nj, '14', '14C', {}, WED_PEAK)).toBe(14.29);
    // off-peak only for NJ-issued transponders
    expect(amount(nj, '14', '14C', {}, WED_OFF)).toBe(14.29);
    expect(amount(nj, '14', '14C', { agency: 'NJ' }, WED_OFF)).toBe(13.58);
    expect(amount(nj, '14', '14C', { agency: 'NJ' }, WED_PEAK)).toBe(14.29);
    // weekends are peak all day
    expect(amount(nj, '14', '14C', { agency: 'NJ' }, SAT_OFF_CLOCK)).toBe(14.29);
    expect(amount(nj, '14', '14C', { payment: 'cash' })).toBe(15.7);
    expect(quote(nj, '14', '14C', opts({ agency: 'NJ' }), WED_OFF).payLabel).toMatch(/off-peak/);
  });

  it('PA Turnpike Gateway (2) → Harrisburg East (247), class 5 high: E-ZPass $168.05', () => {
    expect(amount(fac('pa-turnpike'), '2', '247')).toBe(168.05);
  });

  it('PA Turnpike Delaware River Bridge is directional: 43 → 2 $248.60, 2 → 43 $249.81', () => {
    const pa = fac('pa-turnpike');
    expect(amount(pa, '43', '2')).toBe(248.6);
    expect(amount(pa, '2', '43')).toBe(249.81);
  });

  it('PA Turnpike Northeast Extension 95 → 74: $15.20', () => {
    expect(amount(fac('pa-turnpike'), '95', '74')).toBe(15.2);
  });

  it('Ohio Turnpike Eastgate barrier 239 → 218, class 5 E-ZPass: $9.25', () => {
    expect(amount(fac('ohio-turnpike'), '239', '218')).toBe(9.25);
  });

  it('PA switches to the 2027 schedule at noon on 2027-01-03', () => {
    const pa = fac('pa-turnpike');
    expect(versionAt(pa, Date.parse('2027-01-03T11:59:00-05:00'))!.from).toMatch(/^2026/);
    expect(versionAt(pa, Date.parse('2027-01-03T12:00:00-05:00'))!.from).toMatch(/^2027/);
  });
});

describe('quote never prices missing data as $0', () => {
  it('expired tariff', () => {
    const q = quote(fac('ohio-turnpike'), '239', '218', opts(), Date.parse('2029-02-01T10:00:00-05:00'));
    expect(q).toMatchObject({ amount: null, status: 'expired' });
  });
  it('unknown interchange pair', () => {
    expect(quote(fac('pa-turnpike'), '2', 'nope', opts(), WED_OFF)).toMatchObject({
      amount: null,
      status: 'unavailable',
    });
  });
  it('pending facility', () => {
    expect(quote(fac('holland-tunnel'), 'nj-portal', '*', opts(), WED_OFF)).toMatchObject({
      amount: null,
      status: 'pending',
    });
  });
  it('missing rate cell (-1)', () => {
    const f: Facility = {
      ...fac('pa-turnpike'),
      versions: [
        {
          id: 'x',
          from: '2026-01-01T00:00:00Z',
          to: null,
          sources: [],
          axles: [5],
          pay: ['ezpass', 'plate'],
          rates: { a: { b: [-1, 500] } },
        },
      ],
    };
    expect(quote(f, 'a', 'b', opts(), WED_OFF)).toMatchObject({ amount: null, status: 'unavailable' });
    expect(quote(f, 'a', 'b', opts({ payment: 'plate' }), WED_OFF).amount).toBe(5);
  });
});

describe('time bands', () => {
  it('uses the facility time zone, not the device zone', () => {
    const nj = fac('nj-turnpike');
    expect(isPeak(nj, Date.parse('2026-12-09T12:30:00Z'))).toBe(true); // 07:30 New York
    expect(isPeak(nj, Date.parse('2026-12-09T14:30:00Z'))).toBe(false); // 09:30 New York
    expect(isPeak(nj, Date.parse('2026-12-09T21:30:00Z'))).toBe(true); // 16:30 New York
    expect(isPeak(nj, Date.parse('2026-12-09T23:30:00Z'))).toBe(false); // 18:30 New York (end exclusive)
  });
});
