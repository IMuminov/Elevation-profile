import { describe, expect, it } from 'vitest';
import { isPeak, payColumn, quote, restrictionWarnings, versionAt } from '../../src/tolls/tariff';
import type { Facility, TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// The generated regional files, built from the official tariffs by scripts/tolls/build.mjs.
const region = { facilities: allFacilities() };
const fac = (id: string) => region.facilities.find((f) => f.id === id)!;
/** A known facility whose tariff is not verified yet (no real facility is both pending and in the data for long). */
const pendingFac = (): Facility => ({ ...fac('pa-lincoln-tunnel'), id: 'test-pending', status: 'pending', restrictions: undefined, versions: [] });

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
  it('2029 has no published schedule: the 2028 rates are used, marked as an estimate', () => {
    expect(quote(ohio(), '49', '211', opts(), Date.parse('2029-02-01T10:00:00-05:00'))).toMatchObject({
      amount: 45,
      status: 'estimated',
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
  it('a date with no tariff in force uses the nearest version as an estimate (never $0)', () => {
    const q = quote(fac('ohio-turnpike'), '239', '218', opts(), Date.parse('2029-02-01T10:00:00-05:00'));
    expect(q.status).toBe('estimated');
    expect(q.amount).toBeGreaterThan(0);
    expect(q.reason).toMatch(/applied to this date \(estimate\)/);
  });
  it('unknown interchange pair', () => {
    expect(quote(fac('pa-turnpike'), '2', 'nope', opts(), WED_OFF)).toMatchObject({
      amount: null,
      status: 'unavailable',
    });
  });
  it('pending facility', () => {
    expect(quote(pendingFac(), 'pa-lincoln-tunnel-ny', '*', opts(), WED_OFF)).toMatchObject({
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

describe('facility statuses', () => {
  const pending = pendingFac;
  it('trucks-prohibited: a warning, never a price', () => {
    const f: Facility = { ...pending(), status: 'trucks-prohibited' };
    expect(quote(f, 'pa-lincoln-tunnel-ny', '*', opts(), WED_OFF)).toMatchObject({ amount: null, status: 'prohibited' });
    expect(restrictionWarnings(f)).toEqual(['Trucks are not allowed on this facility']);
  });
  it('local: "Local toll, rate not tracked"', () => {
    expect(quote({ ...pending(), status: 'local' }, 'pa-lincoln-tunnel-ny', '*', opts(), WED_OFF)).toMatchObject({
      amount: null,
      status: 'local',
      reason: 'Local toll, rate not tracked',
    });
  });
  it('restrictions the default truck (80,000 lb, 13 ft 6 in) breaks', () => {
    const f: Facility = { ...fac('pa-turnpike'), restrictions: { maxWeightLb: 40000, maxHeightIn: 150, hazmat: 'No hazardous materials' } };
    expect(restrictionWarnings(f)).toEqual(['Weight limit 40,000 lb', 'Height limit 12 ft 6 in', 'No hazardous materials']);
    expect(restrictionWarnings({ ...f, restrictions: { maxWeightLb: 80000, maxHeightIn: 162 } })).toEqual([]);
  });
});

describe('payment column selection', () => {
  it('a transponder the facility does not accept pays the plate rate', () => {
    const nj = fac('nj-turnpike');
    expect(nj.accepts).toContain('e-zpass');
    const q = quote(nj, '14', '14C', opts({ transponder: 'sunpass' }), WED_OFF);
    expect(q.amount).toBe(15.7); // Toll By Mail = cash rate
    expect(q.payLabel).toMatch(/SunPass not accepted/);
    expect(payColumn(nj, { payment: 'ezpass', agency: 'NJ', transponder: 'e-zpass' }, WED_OFF)!.key).toBe('offpeak');
    // paying cash is unaffected by the transponder setting
    expect(payColumn(nj, { payment: 'cash', agency: 'other', transponder: 'sunpass' }, WED_OFF)!.key).toBe('cash');
  });
  it('off-peak for any transponder (agencies "*") and separate weekend bands', () => {
    const f: Facility = {
      ...fac('nj-turnpike'),
      payments: {
        ezpass: { key: 'day', label: 'Daytime', offPeak: { key: 'night', agencies: ['*'], label: 'Overnight' } },
        plate: { key: 'day', label: 'Daytime' },
        cash: { key: 'day', label: 'Daytime' },
      },
      timeBands: { zone: 'America/Chicago', peak: { weekdays: [['06:00', '22:00']], weekendAllDay: false, weekends: [['06:00', '22:00']] }, basis: 'time of entry' },
    };
    const o = { payment: 'ezpass' as const, agency: 'other' };
    expect(payColumn(f, o, Date.parse('2026-12-09T23:00:00-06:00'))!.key).toBe('night');
    expect(payColumn(f, o, Date.parse('2026-12-09T12:00:00-06:00'))!.key).toBe('day');
    expect(payColumn(f, o, Date.parse('2026-12-12T12:00:00-06:00'))!.key).toBe('day'); // Saturday daytime
    expect(payColumn(f, o, Date.parse('2026-12-12T03:00:00-06:00'))!.key).toBe('night');
  });
  it('peak bands by weekday: a weekend rate from Friday 7 pm to Sunday 11 pm (DelDOT SR 1)', () => {
    const f: Facility = {
      ...fac('nj-turnpike'),
      payments: {
        ezpass: { key: 'weekend', label: 'Weekend', offPeak: { key: 'weekday', agencies: ['*'], label: 'Weekday' } },
        plate: { key: 'weekend', label: 'Weekend' },
        cash: { key: 'weekend', label: 'Weekend' },
      },
      timeBands: {
        zone: 'America/New_York',
        peak: { weekdays: [], weekendAllDay: true, byDay: { 5: [['19:00', '24:00']], 0: [['00:00', '23:00']] } },
        basis: 'time of entry',
      },
    };
    const o = { payment: 'ezpass' as const, agency: 'other' };
    const at = (s: string) => payColumn(f, o, Date.parse(s))!.key;
    expect(at('2026-12-11T18:59:00-05:00')).toBe('weekday'); // Friday
    expect(at('2026-12-11T19:00:00-05:00')).toBe('weekend');
    expect(at('2026-12-12T03:00:00-05:00')).toBe('weekend'); // Saturday (weekendAllDay)
    expect(at('2026-12-13T22:59:00-05:00')).toBe('weekend'); // Sunday
    expect(at('2026-12-13T23:00:00-05:00')).toBe('weekday');
    expect(at('2026-12-14T12:00:00-05:00')).toBe('weekday'); // Monday
  });
  it('an issuer rule for any agency ("*"), after the agency-specific ones', () => {
    const f: Facility = {
      ...fac('nj-turnpike'),
      payments: {
        ezpass: {
          key: 'x',
          label: 'x',
          issuers: [
            { agencies: ['MD'], key: 'md', label: 'E-ZPass Maryland' },
            { agencies: ['*'], key: 'peak', label: 'Peak', zone: 'America/New_York', steps: [{ key: 'night', label: 'Overnight', weekdays: [['00:00', '05:00']], weekends: [['00:00', '05:00']] }] },
          ],
        },
        plate: { key: 'x', label: 'x' },
        cash: { key: 'x', label: 'x' },
      },
    };
    const noon = Date.parse('2026-12-09T12:00:00-05:00');
    expect(payColumn(f, { payment: 'ezpass', agency: 'MD' }, noon)!.key).toBe('md');
    expect(payColumn(f, { payment: 'ezpass', agency: 'PA' }, noon)!.key).toBe('peak');
    expect(payColumn(f, { payment: 'ezpass', agency: 'other' }, Date.parse('2026-12-09T02:00:00-05:00'))!.key).toBe('night');
  });
});

describe('issuer columns with time-of-entry steps', () => {
  const f: Facility = {
    ...fac('nj-turnpike'),
    accepts: ['e-zpass'],
    timeBands: undefined,
    payments: {
      ezpass: {
        key: 'other',
        label: 'Other E-ZPass',
        offPeak: { key: 'never', agencies: ['*'], label: 'ignored for the issuer' },
        issuers: [{ agencies: ['NY'], key: 'ny-off', label: 'NY off-peak', zone: 'America/New_York', steps: [{ key: 'ny-peak', label: 'NY peak', weekdays: [['07:00', '09:00']] }] }],
      },
      plate: { key: 'mail', label: 'Mail' },
      cash: { key: 'mail', label: 'Mail' },
    },
  };
  const col = (agency: string, iso: string, transponder = 'e-zpass') => payColumn(f, { payment: 'ezpass', agency, transponder }, Date.parse(iso))!.key;
  it('the issuer rule wins for its agencies, by weekday band; weekends use its default', () => {
    expect(col('NY', '2026-12-15T07:00:00-05:00')).toBe('ny-peak');
    expect(col('NY', '2026-12-15T09:00:00-05:00')).toBe('ny-off'); // end exclusive
    expect(col('NY', '2026-12-19T08:00:00-05:00')).toBe('ny-off'); // Saturday
    expect(col('other', '2026-12-15T08:00:00-05:00')).toBe('other');
  });
  it('a refused transponder pays the plate rate whatever its issuer', () => {
    expect(col('NY', '2026-12-15T08:00:00-05:00', 'sunpass')).toBe('mail');
  });
});

describe('issuer step bands by weekday (Sunday–Thursday nights)', () => {
  const night: Array<[string, string]> = [['22:00', '24:00']];
  const f: Facility = {
    ...fac('nj-turnpike'),
    accepts: ['e-zpass'],
    timeBands: undefined,
    payments: {
      ezpass: {
        key: 'off',
        label: 'Off-peak',
        issuers: [
          {
            agencies: ['NJ'],
            key: 'off',
            label: 'Off-peak',
            zone: 'America/New_York',
            // "Sundays–Thursdays 10 pm until 6 am the next morning" = Sun–Thu 22:00–24:00 and Mon–Fri 00:00–06:00
            steps: [
              {
                key: 'night',
                label: 'Overnight',
                weekdays: [],
                byDay: { 0: night, 1: [['00:00', '06:00'], ...night], 2: [['00:00', '06:00'], ...night], 3: [['00:00', '06:00'], ...night], 4: [['00:00', '06:00'], ...night], 5: [['00:00', '06:00']] },
              },
            ],
          },
        ],
      },
      plate: { key: 'mail', label: 'Mail' },
      cash: { key: 'mail', label: 'Mail' },
    },
  };
  const col = (iso: string) => payColumn(f, { payment: 'ezpass', agency: 'NJ' }, Date.parse(iso))!.key;
  it('applies on the listed days only', () => {
    expect(col('2026-12-13T23:00:00-05:00')).toBe('night'); // Sunday night
    expect(col('2026-12-17T23:00:00-05:00')).toBe('night'); // Thursday night
    expect(col('2026-12-18T05:59:00-05:00')).toBe('night'); // Friday early morning (after Thursday night)
    expect(col('2026-12-18T23:00:00-05:00')).toBe('off'); // Friday night
    expect(col('2026-12-19T03:00:00-05:00')).toBe('off'); // Saturday early morning
    expect(col('2026-12-14T06:00:00-05:00')).toBe('off'); // end exclusive
  });
});

describe('dynamic pricing', () => {
  const dyn = (max: number[] | null): Facility => ({
    ...fac('pa-turnpike'),
    versions: [
      {
        id: 'x',
        from: '2026-01-01T00:00:00Z',
        to: null,
        pricing: 'dynamic',
        sources: [],
        axles: [5],
        pay: ['ezpass', 'plate'],
        rates: { a: { b: [500, 900] } },
        ...(max ? { ratesMax: { a: { b: max } } } : {}),
      },
    ],
  });
  it('quotes the published min–max', () => {
    expect(quote(dyn([2000, 2400]), 'a', 'b', opts(), WED_OFF)).toMatchObject({ amount: 5, max: 20, status: 'verified' });
  });
  it('without a published maximum the charge is unpriced, never a guessed value', () => {
    expect(quote(dyn(null), 'a', 'b', opts(), WED_OFF)).toMatchObject({ amount: null, status: 'unavailable' });
  });
});
