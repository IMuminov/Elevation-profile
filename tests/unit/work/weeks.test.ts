// §3.3: the week of a trip, rule by rule; I3; a trip changes weeks only when a statement lists it.
import { describe, expect, it } from 'vitest';
import { weekOf } from '../../../src/work/weekOf';
import { buildWork, type WorkInput } from '../../../src/work/model';
import { FIXTURE, load, Z } from './helpers';

const input = (over: Partial<WorkInput> = {}): WorkInput => ({
  loads: FIXTURE.loads, fillups: [], settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: [], enrich: {},
  stops: FIXTURE.stops, now: FIXTURE.now, ...over,
});

describe('weekOf, rule by rule (§3.3)', () => {
  it('rule 1: the pay week of the statement that lists the load', () => {
    expect(weekOf(load('a', '12-05-2026 08:00', '12-08-2026 08:00', { settledWeek: '2026-12-07' }))).toEqual({ key: '2026-12-07', src: 'statement' });
  });
  it('rule 2: the week of its pickup date (Sunday pickup, Tuesday delivery: the pickup week)', () => {
    expect(weekOf(load('a', '12-06-2026 22:00', '12-08-2026 08:00'))).toEqual({ key: '2026-11-30', src: 'pickup-date' });
  });
  it('rule 3: the week of its delivery date when the pickup has no date', () => {
    expect(weekOf(load('a', 'asap', '12-08-2026 08:00'))).toEqual({ key: '2026-12-07', src: 'delivery-date' });
    expect(weekOf(load('b', null, '12-06-2026'))).toEqual({ key: '2026-11-30', src: 'delivery-date' });
  });
  it('else undated; a trip dated by other moments takes its start on the week clock', () => {
    expect(weekOf(load('a', 'asap', null))).toBeNull();
    // Sunday 23:30 Eastern is Monday 04:30 UTC: still the Sunday's week
    expect(weekOf(load('a', 'asap', null), Z('2026-12-14T04:30:00Z'))).toEqual({ key: '2026-12-07', src: 'pickup-date' });
  });
});

describe('weeks of the work model', () => {
  it('I3: every dated trip is in exactly one week; every gap piece in exactly one week', () => {
    const m = buildWork(input());
    for (const t of m.trips) {
      expect(t.weekKey).not.toBeNull();
      expect(m.weeks.filter((w) => w.trips.includes(t))).toHaveLength(1);
      expect(m.weeks.find((w) => w.trips.includes(t))!.key).toBe(t.weekKey);
    }
    for (const p of m.gaps.flatMap((g) => g.pieces)) {
      expect(m.weeks.filter((w) => w.between.pieces.includes(p))).toHaveLength(1);
      expect(m.weeks.find((w) => w.between.pieces.includes(p))!.key).toBe(p.weekKey);
    }
    expect(m.undated.map((l) => l.id)).toEqual(['L8']);
    expect(m.weeks.flatMap((w) => w.trips)).toHaveLength(m.trips.length);
  });
  it('a trip changes weeks only when a statement lists it', () => {
    const without = buildWork(input({ settlements: [] }));
    const withIt = buildWork(input());
    const wk = (m: ReturnType<typeof buildWork>, id: string) => m.trips.find((t) => t.id === id)!;
    // L3 is picked up Saturday Nov 14 and delivered Monday Nov 16: its pickup week, until the statement lists it
    expect([wk(without, 'L3').weekKey, wk(without, 'L3').weekSrc]).toEqual(['2026-11-09', 'pickup-date']);
    expect([wk(withIt, 'L3').weekKey, wk(withIt, 'L3').weekSrc]).toEqual(['2026-11-16', 'statement']);
    // L6 (Saturday → Monday) is on no statement: its pickup week either way
    expect(wk(without, 'L6').weekKey).toBe('2026-11-16');
    expect(wk(withIt, 'L6').weekKey).toBe('2026-11-16');
    // nothing else moves
    for (const t of withIt.trips) if (t.id !== 'L3') expect(t.weekKey).toBe(wk(without, t.id).weekKey);
  });
  it('a week\'s status: future, current, settled, closed; the current week and every settled week are always there', () => {
    const m = buildWork(input());
    expect(m.weeks.map((w) => [w.key, w.status])).toEqual([
      ['2026-11-30', 'current'], ['2026-11-23', 'closed'], ['2026-11-16', 'settled'], ['2026-11-09', 'closed'],
    ]);
    const later = buildWork(input({ now: Z('2026-11-20T12:00:00Z') }));
    expect(later.weeks.find((w) => w.key === '2026-11-30')?.status).toBe('future');
    const empty = buildWork(input({ loads: [], stops: [] }));
    expect(empty.weeks.map((w) => w.key)).toEqual(['2026-11-30', '2026-11-16']); // Part 5: the statement's week too
    expect(buildWork(input({ loads: [], stops: [], settlements: [] })).weeks.map((w) => w.key)).toEqual(['2026-11-30']);
    expect(empty.today).toBe('2026-12-02');
  });
  it('fuel bought in a week: the fill-ups dated in it', () => {
    const fill = (id: string, when: string, gallons: number, totalUsd: number) => ({
      id, gallons, pricePerGal: totalUsd / gallons, totalUsd, retailPerGal: null, receiptNo: null, odometer: null, when, whenIsNow: false,
      location: { lat: null, lng: null, label: null }, addedAt: when,
    });
    const m = buildWork(input({ fillups: [fill('f1', '2026-11-22', 100, 350), fill('f2', '2026-11-23T06:00', 50, 180), fill('f3', '2026-11-29', 10, 40)] }));
    const w = (k: string) => m.weeks.find((x) => x.key === k)!.fuel;
    expect([w('2026-11-16').boughtGal, w('2026-11-16').boughtUsd, w('2026-11-16').fillupIds]).toEqual([100, 350, ['f1']]);
    expect([w('2026-11-23').boughtGal, w('2026-11-23').boughtUsd, w('2026-11-23').fillupIds]).toEqual([60, 220, ['f2', 'f3']]);
    expect(w('2026-11-23').burnedGal).not.toBeNull(); // the fuel of its trips and gap pieces (Part 4)
  });
});
