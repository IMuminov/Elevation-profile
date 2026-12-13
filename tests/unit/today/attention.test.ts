import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import type { Reconciliation } from '../../../src/money/reconcile';
import { needsAttention, noTapItems, statementDiffCount, unrecordedDays } from '../../../src/today/attention';
import { attentionTarget } from '../../../src/today/state';
import { buildWork } from '../../../src/work/model';
import { load as workLoad, stop as gpsStop, Z } from '../work/helpers';

// Part 12: the rows are read off the work model (I5). Made up; "now" is Thu Dec 10 (Eastern time).
const NOW = Z('2026-12-10T17:00:00Z');
const stop = (city: string) => ({ when: null, address: `${city}, TX`, zip: null, city, state: 'TX' });
const load = (id: string, rate: number | null): Load => ({
  id, loadNo: id, broker: null, pickup: stop('Dallas'), delivery: stop('Austin'), miles: { deadhead: null, loaded: 200, total: 200 },
  rate, weight: null, equipment: null, commodity: null,
});
const day = (id: string, d: number, extra: Partial<Load> = {}): Load =>
  workLoad(id, `12-0${d}-2026 08:00`, `12-0${d}-2026 18:00`, { weight: '40000 lb', deliveredAt: `2026-12-0${d}T23:30:00.000Z`, ...extra });
const fill = (id: string, when: string, odometer: number | null): Fillup => ({
  id, gallons: 100, pricePerGal: 4, totalUsd: 400, retailPerGal: null, receiptNo: null, odometer, when, whenIsNow: false,
  location: { lat: null, lng: null, label: 'Example Stop' }, addedAt: when,
});
// a fill-up before every trip gives the fuel a price (no fill-up at all: every trip waits for fuel)
const F0 = fill('f0', '2026-11-20T10:00', 500);
const work = (loads: Load[], stops = [gpsStop('rest', '2026-11-30T12:00:00Z', '2026-11-30T13:00:00Z')], fillups: Fillup[] = []) =>
  buildWork({ loads, fillups: [F0, ...fillups], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops, now: NOW });

describe('needsAttention', () => {
  it('lists no-rate first, then waiting for fuel, then statements, then the data gaps', () => {
    const loads = [day('a', 7), day('c', 8, { rate: null }), day('w', 9, { weight: null })];
    const items = needsAttention({ work: work(loads), fillups: [], statementDiffs: new Map([['2026-12-07', 2]]) });
    expect(items.map((i) => i.kind)).toEqual(['no-rate', 'statement', 'no-weight']);
    expect(items[0]!.loadId).toBe('c');
    expect(items[1]!.detail).toContain('2 differences');
    expect(items[2]).toMatchObject({ loadId: 'w', detail: expect.stringContaining('⚖️ Weight') });
  });

  it('a closed trip with a rate whose fuel is not known yet is waiting for fuel', () => {
    const w = work([day('a', 7)]);
    const t = w.trips[0]!;
    const items = needsAttention({ work: { ...w, trips: [], weeks: w.weeks.map((x) => ({ ...x, trips: x.trips.map(() => ({ ...t, money: { ...t.money, fuelUsd: null } })) })) }, fillups: [] });
    expect(items.map((i) => i.kind)).toEqual(['fuel-pending']);
  });

  it('a fill-up of the newest weeks without trip miles', () => {
    const items = needsAttention({ work: work([day('a', 7)], undefined, [fill('f1', '2026-12-08T10:00', null), fill('f2', '2026-12-09T10:00', 600)]), fillups: [fill('f1', '2026-12-08T10:00', null), fill('f2', '2026-12-09T10:00', 600)] });
    expect(items.filter((i) => i.kind === 'fillup-miles').map((i) => i.id)).toEqual(['fmiles:f1']);
    expect(attentionTarget(items.find((i) => i.kind === 'fillup-miles')!)).toEqual({ kind: 'data', item: 'fillups' });
  });

  it('looks at the newest four weeks only and caps the list', () => {
    const old = workLoad('old', '11-03-2026 08:00', '11-03-2026 18:00', { rate: null });
    expect(needsAttention({ work: work([old]), fillups: [] }).map((i) => i.loadId)).not.toContain('old');
    const many = Array.from({ length: 9 }, (_, i) => day(`m${i}`, 1 + (i % 9), { rate: null }));
    expect(needsAttention({ work: work(many), fillups: [] })).toHaveLength(8);
  });

  it('is empty when everything is in order', () => {
    expect(needsAttention({ work: work([day('a', 7)]), fillups: [] })).toEqual([]);
  });
});

describe('a day the phone did not record', () => {
  it('none without any recording; else every past day of the newest weeks with no minute of track, newest first', () => {
    const w = work([day('a', 7)]);
    expect(unrecordedDays(w)).toEqual([]);
    const sample = (iso: string) => ({ t0: Z(iso), t1: Z(iso) + 50_000, dt: 50, mv: 50, m: 1000, d: 900, lng: -74, lat: 40.7 });
    const track = { samples: [sample('2026-12-07T15:00:00Z'), sample('2026-12-09T15:00:00Z')], segments: [] };
    expect(unrecordedDays({ ...w, track: track as unknown as NonNullable<typeof w.track> })).toEqual(['2026-12-08']);
    const items = needsAttention({ work: { ...w, track: track as unknown as NonNullable<typeof w.track> }, fillups: [] });
    expect(items.map((i) => i.title)).toEqual(['Tue, Dec 8: not recorded']);
    expect(attentionTarget(items[0]!)).toEqual({ kind: 'data', item: 'days' });
  });
});

describe('statementDiffCount', () => {
  const rec = (o: Partial<Reconciliation>): Reconciliation => ({ loads: [], extra: [], fuel: { billedUsd: 0, billedGal: 0, appUsd: 0, appGal: 0, missing: [], priceDiffs: [] }, tollsUsd: 0, appTollsUsd: 0, cutPercent: { statement: 12, app: 12 }, otherDeductionsUsd: 0, ...o });
  it('counts differing gross, other week, missing loads, fuel and prices', () => {
    const l = (o: object) => ({ statement: {}, load: load('a', 1), grossDiffUsd: 0, appWeek: null, sameWeek: true, tollsUsd: 0, ...o }) as Reconciliation['loads'][number];
    const r = rec({ loads: [l({}), l({ grossDiffUsd: 50 }), l({ sameWeek: false }), l({ load: null })], extra: [load('z', 1)] });
    expect(statementDiffCount(r)).toBe(4);
    expect(statementDiffCount(rec({}))).toBe(0);
  });
});

describe('a delivered load with no Delivered tap and no recording (Part 11)', () => {
  // made up: three loads delivered last week (Eastern time); "now" is Thu Dec 10
  const now = Date.parse('2026-12-10T17:00:00Z');
  const A = workLoad('A', '12-01-2026 08:00', '12-01-2026 18:00');
  const B = workLoad('B', '12-02-2026 08:00', '12-02-2026 18:00', { deliveredAt: '2026-12-02T23:30:00.000Z' });
  const C = workLoad('C', '12-03-2026 08:00', '12-03-2026 18:00');
  const OLD = workLoad('OLD', '10-01-2026 08:00', '10-01-2026 18:00');
  const NEXT = workLoad('N', '12-14-2026 08:00', '12-14-2026 18:00');
  const gpsC = [gpsStop('delivery', '2026-12-03T22:50:00Z', '2026-12-04T00:10:00Z', 'C')];
  const model = (stops = gpsC) => buildWork({ loads: [A, B, C, OLD, NEXT], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops, now });

  it('lists only closed trips of the newest weeks whose end is the appointment: a tap or the Logger clears it', () => {
    const items = noTapItems(model());
    expect(items.map((i) => i.loadId)).toEqual(['A']);
    expect(items[0]).toMatchObject({ kind: 'no-tap', detail: 'Delivered: no Delivered tap and no recording', weekKey: '2026-11-30' });
    // without the recording, C is listed too, newest first
    expect(noTapItems(model([])).map((i) => i.loadId)).toEqual(['C', 'A']);
  });

  it('comes after the other kinds and opens the trip', () => {
    const items = needsAttention({ work: model(), fillups: [] }).filter((i) => i.kind === 'no-tap' || i.kind === 'no-rate');
    expect(items.map((i) => i.kind)).toEqual(['no-tap']);
    expect(attentionTarget(items[0]!)).toEqual({ kind: 'load', id: 'A' });
  });
});
