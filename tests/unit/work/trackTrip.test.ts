// Part 7: the GPS into trips (§3.1, §4.1–§4.3). A trip over three days and two time zones; a day missing in the
// middle; the engine hours placing idle at the receiver in the trip and idle at a truck stop afterwards between loads;
// on the fixture's six days, R1–R3 on real stops, I1, I2 and the week's idle on loads and between. Everything made up.
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import type { Load } from '../../../src/loads/api';
import { stopInstant } from '../../../src/loads/time';
import type { LoadPlaces } from '../../../src/trip/link';
import { buildWork, type WorkInput } from '../../../src/work/model';
import type { WorkModel } from '../../../src/work/types';
import { buildFacts, lngFor, type Leg } from './factsKit';
import { FIXTURE, FIXTURE_EDITS, FIXTURE_FACTS, FIXTURE_PLACES, load, Z } from './helpers';

const H = 3600;
const LAT = 40;

function placesOf(l: Load, pickup: number | null, delivery: number | null): LoadPlaces {
  const p = (s: Load['pickup'], lng: number | null) => ({ at: lng === null ? null : ([lng, LAT] as [number, number]), fromTs: stopInstant(s, 'start'), toTs: stopInstant(s, 'end'), label: 'made-up place', tz: null });
  return { loadId: l.id, loadNo: l.loadNo, pickup: p(l.pickup, pickup), delivery: p(l.delivery, delivery) };
}
const withState = (l: Load, pickup: string, delivery: string): Load => ({ ...l, pickup: { ...l.pickup!, state: pickup }, delivery: { ...l.delivery!, state: delivery } });

function model(over: Partial<WorkInput>): WorkModel {
  return buildWork({ loads: [], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, now: 0, ...over });
}

/** I1 on a model: phases and gaps touch, from the first trip's start to now. */
function tiles(m: WorkModel, now: number): void {
  const spans: [number, number][] = [];
  for (const t of m.trips) for (const p of t.phases) if (p.startTs < now) spans.push([p.startTs, Math.min(p.endTs ?? now, now)]);
  for (const g of m.gaps) spans.push([g.startTs, g.endTs ?? now]);
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let at = spans[0]![0];
  for (const [s, e] of spans) { expect(s).toBe(at); at = e; }
  expect(at).toBe(now);
}

describe('a trip over three days and two time zones', () => {
  // picked up in Illinois on Monday morning (Central), delivered in New York on Wednesday (Eastern)
  // the appointments sent to the bot match the hours the truck was there (the trip's times come only from them)
  const T = withState(load('T', '11-30-2026 07:00-09:00', '12-02-2026 02:00-04:30', { miles: { deadhead: 20, loaded: 1000, total: 1020 } }), 'IL', 'NY');
  const shipper = -88, receiver = shipper + lngFor(1000, LAT);
  const legs: Leg[] = [
    { drive: shipper, until: '2026-11-30T13:00:00Z' },
    { stand: true, until: '2026-11-30T15:00:00Z' }, // at the shipper 07:00–09:00 CST
    { drive: shipper + lngFor(400, LAT), until: '2026-11-30T23:00:00Z' },
    { stand: true, until: '2026-12-01T09:00:00Z', engine: [['off', '2026-12-01T09:00:00Z']] }, // the night over midnight: logger off
    { drive: shipper + lngFor(800, LAT), until: '2026-12-01T17:00:00Z' },
    { stand: true, until: '2026-12-02T03:00:00Z', engine: [['off', '2026-12-02T03:00:00Z']] },
    { drive: receiver, until: '2026-12-02T07:00:00Z' },
    { stand: true, until: '2026-12-02T09:30:00Z' }, // at the receiver 02:00–04:30 EST
    { drive: receiver + lngFor(25, LAT), until: '2026-12-02T10:00:00Z' },
  ];
  const timeline = { start: '2026-11-30T12:00:00Z', lng: shipper - lngFor(50, LAT), lat: LAT, zones: [['2026-11-30T00:00:00Z', 'America/Chicago'], ['2026-12-01T05:00:00Z', 'America/New_York']] as [string, string][], legs };
  const now = Z('2026-12-03T12:00:00Z');
  const places = [placesOf(T, shipper, receiver)];

  it('the facts are three local days on two clocks', () => {
    expect(buildFacts(timeline).map((f) => `${f.date} ${f.tz}`)).toEqual(['2026-11-30 America/Chicago', '2026-12-01 America/New_York', '2026-12-02 America/New_York']);
  });

  it('R1, R3: the four moments are the load\'s appointments, not the Trip Logger\'s stops; the trip runs from arriving at the shipper to leaving the receiver', () => {
    const m = model({ loads: [T], facts: buildFacts(timeline), places, now });
    const t = m.trips[0]!;
    expect(t.pickup.arrive).toEqual({ ts: Z('2026-11-30T13:00:00Z'), src: 'board' });
    expect(t.pickup.depart).toEqual({ ts: Z('2026-11-30T15:00:00Z'), src: 'board' });
    expect(t.delivery.arrive).toEqual({ ts: Z('2026-12-02T07:00:00Z'), src: 'board' });
    expect(t.delivery.depart).toEqual({ ts: Z('2026-12-02T09:30:00Z'), src: 'board' });
    expect([t.startTs, t.endTs]).toEqual([Z('2026-11-30T13:00:00Z'), Z('2026-12-02T09:30:00Z')]);
    // the two nights over midnight are one stop each again
    expect(t.stops.map((s) => s.kind)).toEqual(['pickup', 'rest', 'rest', 'delivery']);
    tiles(m, now);
  });

  it('§4.1, §4.2: GPS miles and coverage of the loaded phase, its time; no warning', () => {
    const t = model({ loads: [T], facts: buildFacts(timeline), places, now }).trips[0]!;
    expect(t.miles.loaded).toEqual({ v: 1000, src: 'board', est: false });
    expect(Math.abs(t.miles.gps! - 1000)).toBeLessThan(2); // made-up roads: degrees along a latitude
    expect(t.miles.coverage).toBeCloseTo(1, 6);
    const loaded = t.phases[1]!.time;
    expect(loaded.movingS).toBeCloseTo(20 * H, 0);
    expect(loaded.stoppedS).toBeCloseTo(20 * H, 0);
    expect(loaded.offS).toBeCloseTo(20 * H, 0);
    expect(loaded.unrecordedS).toBeCloseTo(0, 6);
    expect(t.notes.filter((n) => /GPS|recording/.test(n.text))).toEqual([]);
  });

  it('R2: the drive after leaving the receiver is between loads, with its GPS miles', () => {
    const m = model({ loads: [T], facts: buildFacts(timeline), places, now });
    const g = m.gaps[0]!;
    expect(g.startTs).toBe(Z('2026-12-02T09:30:00Z'));
    expect(g.pieces[0]!.time.movingS).toBeCloseTo(0.5 * H, 0);
  });

  it('a day missing in the middle: coverage falls, the miles are the load\'s, and the trip says so', () => {
    const t = model({ loads: [T], facts: buildFacts({ ...timeline, skip: ['2026-12-01'] }), places, now }).trips[0]!;
    expect(t.miles.coverage!).toBeLessThan(0.9);
    expect(t.miles.loaded).toEqual({ v: 1000, src: 'board', est: false });
    expect(t.notes).toContainEqual(expect.objectContaining({ level: 'info', text: 'No recording on Dec 1: these miles are the load board’s' }));
    // the moments are the appointments whatever the recording holds
    expect(t.pickup.arrive?.src).toBe('board');
    expect(t.delivery.depart?.src).toBe('board');
  });

  it('a load without board miles and a day missing: no GPS miles either (I6)', () => {
    const bare = { ...T, miles: { deadhead: null, loaded: null, total: null } } as unknown as Load;
    const t = model({ loads: [bare], facts: buildFacts({ ...timeline, skip: ['2026-12-01'] }), places, now }).trips[0]!;
    expect(t.miles.loaded).toBeNull();
    expect(t.notes).toContainEqual(expect.objectContaining({ text: 'No recording on Dec 1: the miles are not known' }));
  });
});

describe('§4.3: engine hours place the idle', () => {
  // A: shipper (engine off), drive 200 mi, receiver 2 h engine on. Between loads: 25 mi to a truck stop, 3 h there
  // (the phone could not tell the engine), the fill-up at 17:00 EST, 25 mi to B's shipper.
  const A = load('A', '12-07-2026 07:00-08:00', '12-07-2026 12:00-14:00', { miles: { deadhead: 10, loaded: 200, total: 210 } });
  const B = load('B', '12-07-2026 18:00', '12-08-2026 10:00', { miles: { deadhead: 25, loaded: 300, total: 325 } });
  const shipper = -80, receiver = shipper + lngFor(200, LAT), truckStop = receiver + lngFor(25, LAT), shipperB = truckStop + lngFor(25, LAT);
  const legs: Leg[] = [
    { stand: true, until: '2026-12-07T11:30:00Z' }, // the fuel stop of the first fill-up, engine on
    { drive: shipper, until: '2026-12-07T12:00:00Z' },
    { stand: true, until: '2026-12-07T13:00:00Z', engine: [['off', '2026-12-07T13:00:00Z']] },
    { drive: receiver, until: '2026-12-07T17:00:00Z' },
    { stand: true, until: '2026-12-07T19:00:00Z' }, // 2 h at the receiver, engine on
    { drive: truckStop, until: '2026-12-07T19:30:00Z' },
    { stand: true, until: '2026-12-07T22:30:00Z', engine: [['unknown', '2026-12-07T22:30:00Z']] },
    { drive: shipperB, until: '2026-12-07T23:00:00Z' },
    { stand: true, until: '2026-12-07T23:30:00Z', engine: [['off', '2026-12-07T23:30:00Z']] },
  ];
  const facts = buildFacts({ start: '2026-12-07T10:00:00Z', lng: shipper - lngFor(25, LAT), lat: LAT, zones: [['2026-12-07T00:00:00Z', 'America/New_York']], legs });
  const fill = (id: string, when: string, engineMinutes: number | null): Fillup => ({
    // engine hours are read with the trip miles; these are below the track's, so no driving is added for miles without track
    id, gallons: 60, pricePerGal: 4, totalUsd: 240, retailPerGal: null, receiptNo: null, odometer: engineMinutes === null ? null : 240, engineMinutes,
    tz: 'America/New_York', when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: `${when}:00Z`,
  });
  // 11:00–22:00 UTC: 5 h of driving and 3.5 h of idle: 0.5 h at the first fuel stop, 2 h at the receiver, 1 h at the truck stop
  const fillups = [fill('FA', '2026-12-07T06:00', null), fill('FB', '2026-12-07T17:00', (5 + 3.5) * 60)];
  const now = Z('2026-12-08T12:00:00Z');
  const m = model({ loads: [A, B], fillups, facts, places: [placesOf(A, shipper, receiver), placesOf(B, shipperB, null)], now });
  const a = m.trips[0]!, gap = m.gaps[0]!;

  it('the trip ends leaving the receiver; the truck stop is between loads', () => {
    expect(a.delivery.depart).toEqual({ ts: Z('2026-12-07T19:00:00Z'), src: 'board' });
    expect([gap.startTs, gap.endTs]).toEqual([Z('2026-12-07T19:00:00Z'), Z('2026-12-07T23:00:00Z')]);
  });

  it('the 2 h of idle at the receiver are in the trip', () => {
    expect(a.fuel.idleS).toBeCloseTo(2 * H, 0);
    expect(a.phases[2]!.time.idleS).toBeCloseTo(2 * H, 0);
    expect(a.phases[0]!.time.idleS).toBeCloseTo(0, 6);
  });

  it('the rest of the engine hours\' idle (1 h) is at the truck stop, between loads; the rest of the stop is engine off', () => {
    const p = gap.pieces[0]!;
    expect(p.fuel.idleS).toBeCloseTo(1 * H, 0);
    expect(p.time.idleS).toBeCloseTo(1 * H, 0);
    // 2.5 h of the stop lie in the interval (1 h on, 1.5 h off); the last half hour is after the fill-up, still unknown
    expect(p.time.offS).toBeCloseTo(1.5 * H, 0);
    expect(p.time.unknownS).toBeCloseTo(0.5 * H, 0);
  });

  it('I2: the interval\'s gallons and dollars are given out in full', () => {
    for (const k of m.intervals.filter((i) => i.slices.length)) {
      expect(k.slices.reduce((t, s) => t + s.gal, 0)).toBeCloseTo(k.gal, 6);
      expect(k.slices.reduce((t, s) => t + s.usd, 0)).toBeCloseTo(k.usd, 6);
    }
  });
});

describe('the fixture\'s six recorded days', () => {
  const now = FIXTURE.now;
  const m = buildWork({ loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: FIXTURE_EDITS, facts: FIXTURE_FACTS, places: FIXTURE_PLACES, enrich: {}, now });
  const trip = (id: string) => m.trips.find((t) => t.id === id)!;

  it('R1: L4 runs from arriving at its shipper to leaving its receiver, as the owner gave them', () => {
    const t = trip('L4');
    expect([t.startTs, t.endTs]).toEqual([Z('2026-11-17T11:00:00Z'), Z('2026-11-18T10:00:00Z')]);
    expect(t.stops.filter((s) => s.loadId === 'L4').map((s) => s.kind)).toEqual(['pickup', 'delivery']);
  });

  it('R2: the drive from L4\'s receiver to L5\'s shipper is between loads: L5\'s deadhead first (owner), else the GPS (21 mi)', () => {
    const g = m.gaps.find((x) => x.fromTripId === 'L4')!;
    expect(g.toTripId).toBe('L5');
    expect([g.startTs, g.endTs]).toEqual([Z('2026-11-18T10:00:00Z'), Z('2026-11-18T10:30:00Z')]);
    expect(g.emptyMiles).toEqual({ v: 50, src: 'board', est: false });
    const noDeadhead = buildWork({ fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: FIXTURE_EDITS, facts: FIXTURE_FACTS, places: FIXTURE_PLACES, enrich: {}, now, loads: FIXTURE.loads.map((l) => (l.id === 'L5' ? { ...l, miles: { ...l.miles, deadhead: null } } : l)) });
    const h = noDeadhead.gaps.find((x) => x.fromTripId === 'L4')!;
    expect(h.emptyMiles?.src).toBe('gps');
    expect(h.emptyMiles!.v).toBeCloseTo(21, 0);
  });

  it('R3: the moments are the owner\'s (typed, else Picked up / Delivered), else the appointment; never the recording', () => {
    for (const id of ['L4', 'L5']) {
      const t = trip(id);
      expect([t.pickup.arrive, t.pickup.depart, t.delivery.arrive, t.delivery.depart].map((x) => x?.src)).toEqual(['override', 'override', 'override', 'override']);
    }
    expect(trip('L3').pickup.arrive?.src).toBe('board');
    expect(trip('L3').delivery.depart?.src).toBe('override');
    expect(trip('L6').pickup.arrive?.src).toBe('override');
    expect(trip('L6').delivery.depart?.src).toBe('board');
    // with nothing typed, the recorded stops change nothing: the appointments
    const bare = buildWork({ loads: FIXTURE.loads, fillups: FIXTURE.fillups, settlements: FIXTURE.settlements, costs: null, estimates: {}, edits: {}, facts: FIXTURE_FACTS, places: FIXTURE_PLACES, enrich: {}, now });
    for (const t of bare.trips) for (const x of [t.pickup.arrive, t.pickup.depart, t.delivery.arrive, t.delivery.depart]) expect(['board', 'button']).toContain(x?.src);
  });

  it('I1 and I2 hold with the track', () => {
    tiles(m, now);
    for (const k of m.intervals.filter((i) => i.slices.length)) {
      expect(k.slices.reduce((t, s) => t + s.gal, 0)).toBeCloseTo(k.gal, 6);
      expect(k.slices.reduce((t, s) => t + s.usd, 0)).toBeCloseTo(k.usd, 6);
    }
  });

  it('the week of Nov 16 shows idle hours on loads and between loads', () => {
    const w = m.weeks.find((x) => x.key === '2026-11-16')!;
    const onLoads = w.trips.reduce((t, x) => t + (x.fuel.idleS ?? 0), 0);
    expect(onLoads).toBeGreaterThan(H);
    expect(w.between.idleS!).toBeGreaterThan(H);
    expect(w.fuel.idleS).toBeCloseTo(onLoads + w.between.idleS!, 6);
    // the gaps of the week have their recorded time
    expect(w.between.pieces.every((p) => p.time.movingS !== null)).toBe(true);
  });
});
