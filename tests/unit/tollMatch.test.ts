import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, tollRunsOf, type TripManeuver, type TruckTrip } from '../../src/routing/trip';
import { checkTollFree, matchTolls } from '../../src/tolls/match';
import type { Facility, TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';
import type { LngLat, Route } from '../../src/types';

// The generated regional files, built from the official tariffs by scripts/tolls/build.mjs.
const region = { facilities: allFacilities() };
const options: TollOptions = {
  axles: 5,
  payment: 'ezpass',
  agency: 'other',
  departure: Date.parse('2026-12-09T10:00:00-05:00'),
};

function fixtureRoutes(name: string): Route[] {
  const d = JSON.parse(readFileSync(`tests/fixtures/${name}`, 'utf8')) as {
    trip: TruckTrip;
    alternates?: Array<{ trip: TruckTrip }>;
  };
  return [d.trip, ...(d.alternates ?? []).map((a) => a.trip)].map(parseTrip);
}
const match = (r: Route, facilities: Facility[] = region.facilities, o = options) =>
  matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: o, duration: r.duration });

describe('Youngstown OH → Jersey City NJ (recorded Valhalla truck routes)', () => {
  const routes = fixtureRoutes('valhalla-yng-jc.json');

  it('the provider gives toll stretches for every candidate', () => {
    expect(routes).toHaveLength(3);
    for (const r of routes) expect(r.tollRuns).toBeDefined();
  });

  it('route via I-80 and the Holland Tunnel approach: flagged approach is not charged (tunnel is New York-bound only)', () => {
    const res = match(routes[0]!);
    expect(res.charges.map((c) => c.kind)).toEqual(['no-charge']);
    expect(res.charges[0]!.facility!.id).toBe('holland-tunnel');
    expect(res).toMatchObject({ known: 0, complete: true, unpriced: 0 });
  });

  it('an out-of-scope facility is never shown', () => {
    const facilities = region.facilities.map((f) => (f.id === 'holland-tunnel' ? { ...f, status: 'out-of-scope' as const } : f));
    const res = match(routes[0]!, facilities);
    expect(res.charges.some((c) => c.facility?.id === 'holland-tunnel')).toBe(false);
  });

  it('a facility trucks may not use is listed as prohibited and keeps the route unranked', () => {
    const facilities = region.facilities.map((f) => (f.id === 'pa-turnpike' ? { ...f, status: 'trucks-prohibited' as const } : f));
    const res = match(routes[1]!, facilities);
    expect(res.prohibited).toEqual(['Pennsylvania Turnpike']);
    expect(res.complete).toBe(false);
  });

  it('route via the PA Turnpike NE Extension and NJ Turnpike: priced tickets; flagged I-78 before 14 is "No charge"', () => {
    const res = match(routes[1]!);
    const tickets = res.charges.filter((c) => c.kind === 'ticket');
    expect(tickets.map((c) => [c.facility!.id, c.entry!.id, c.exit!.id, c.quote!.amount])).toEqual([
      ['pa-turnpike', '95', '74', 15.2],
      ['nj-turnpike', '14', '14C', 14.29],
    ]);
    expect(tickets[0]!.direction).toBe('southbound');
    expect(tickets[1]!.direction).toBe('eastbound');
    expect(res.known).toBeCloseTo(29.49, 10);
    // the router flags I-78 Express west of interchange 14: OSM tags only the ways at the interchange as toll, and the
    // router flags the whole maneuver that contains them (QA, 2026-12-15): the entry plaza's maneuver, "No charge"
    expect(res.complete).toBe(true);
    expect(res.unpriced).toBe(0);
    const free = res.charges.find((c) => c.kind === 'no-charge')!;
    expect(free.note).toMatch(/ends at 14, where the route gets on the New Jersey Turnpike/);
    expect(free.to - free.from).toBeGreaterThan(5000);
  });

  it('NJ-issued E-ZPass off-peak lowers only the NJ Turnpike charge', () => {
    // entry time is estimated along the route: leave at 4 am so the NJ Turnpike is reached mid-morning
    const early = Date.parse('2026-12-09T04:00:00-05:00');
    expect(match(routes[1]!, region.facilities, { ...options, departure: early }).known).toBeCloseTo(
      29.49,
      10,
    );
    const res = match(routes[1]!, region.facilities, { ...options, departure: early, agency: 'NJ' });
    expect(res.known).toBeCloseTo(15.2 + 13.58, 10);
  });

  it('a router-declared toll-free route is checked against the tariffs', () => {
    for (const r of fixtureRoutes('valhalla-yng-jc-notoll.json')) {
      expect(r.tollRuns).toEqual([]);
      expect(checkTollFree(r.coordinates, region.facilities).free).toBe(true);
    }
    // a tolled route is not "free" even if the provider forgot to flag it
    expect(checkTollFree(routes[1]!.coordinates, region.facilities).suspect).toContain(
      'Pennsylvania Turnpike',
    );
  });
});

// ---- synthetic geometry: a straight east-west ticket road at lat 40 ----
const lat = 40;
const at = (km: number, dLat = 0): LngLat => [-80 + km / 85.2, lat + dLat];
const line = (k0: number, k1: number, dLat = 0, step = 0.5): LngLat[] => {
  const out: LngLat[] = [];
  const n = Math.round(Math.abs(k1 - k0) / step);
  for (let i = 0; i <= n; i++) out.push(at(k0 + ((k1 - k0) * i) / n, dLat));
  return out;
};
const version = (rates: Record<string, Record<string, number[]>>) => ({
  id: 't',
  from: '2026-01-01T00:00:00-05:00',
  to: null,
  sources: [],
  axles: [5],
  pay: ['ezpass', 'plate'],
  rates,
});
const pays = {
  ezpass: { key: 'ezpass', label: 'E-ZPass' },
  plate: { key: 'plate', label: 'Plate' },
  cash: { key: 'plate', label: 'Plate' },
};
const pike: Facility = {
  id: 'test-pike',
  name: 'Test Turnpike',
  operator: 'test',
  states: ['XX'],
  fhwaIds: [],
  kind: 'ticket',
  status: 'verified',
  roads: ['Test Turnpike'],
  payments: pays,
  nodes: ['1', '2', '3', '4'].map((id, i) => ({
    id,
    name: `Exit ${id}`,
    road: 'Test Turnpike',
    at: [at(i * 20)],
  })),
  notes: [],
  sources: [],
  verified: '2026-12-08',
  versions: [
    version({ '1': { '4': [3000, 4000], '2': [1000, 1500], '3': [2000, 2500] }, '4': { '1': [3100, 4100] } }),
  ],
};
const bridge: Facility = {
  ...pike,
  id: 'test-bridge',
  name: 'Test Bridge',
  kind: 'point',
  roads: ['Test Bridge'],
  nodes: undefined,
  points: [{ id: 'east', name: 'Test Bridge (eastbound)', at: at(100), bearing: 90 }],
  versions: [version({ east: { '*': [2500, 3000] } })],
};
const run = (coords: LngLat[], from: number, to: number, names = ['Test Turnpike'], exit?: string) => ({
  coords,
  runs: [{ from, to, names, exit }],
});
const m = (
  x:
    | ReturnType<typeof run>
    | { coords: LngLat[]; runs: Array<{ from: number; to: number; names: string[]; exit?: string }> },
  facilities = [pike, bridge],
) => matchTolls({ coords: x.coords, runs: x.runs, facilities, options, duration: 3600 });

describe('ticket matching', () => {
  it('charges entry → exit, ignoring interchanges merely passed', () => {
    const coords = line(-5, 65);
    const res = m(run(coords, 0, coords.length - 1));
    expect(res.charges).toHaveLength(1);
    expect(res.charges[0]).toMatchObject({
      kind: 'ticket',
      direction: 'eastbound',
      entry: { id: '1' },
      exit: { id: '4' },
    });
    expect(res.known).toBe(30);
    expect(res.complete).toBe(true);
  });

  it('the opposite direction uses its own published rate', () => {
    const coords = line(65, -5);
    const res = m(run(coords, 0, coords.length - 1));
    expect(res.charges[0]).toMatchObject({ direction: 'westbound', entry: { id: '4' }, exit: { id: '1' } });
    expect(res.known).toBe(31);
  });

  it('different exits on the same ticket road are priced differently', () => {
    const toExit2 = line(-5, 22);
    const toExit3 = line(-5, 42);
    expect(m(run(toExit2, 0, toExit2.length - 1)).known).toBe(10);
    expect(m(run(toExit3, 0, toExit3.length - 1)).known).toBe(20);
  });

  it('a signed exit number wins over the nearest interchange', () => {
    const coords = line(-5, 65);
    // the flagged stretch ends near 4, but the router says the route left at exit 3
    expect(m(run(coords, 0, coords.length - 1, ['Test Turnpike'], '3')).charges[0]!.exit!.id).toBe('3');
  });

  it('a ticket split over several flagged stretches is counted once', () => {
    const coords = line(-5, 65);
    const mid = Math.round(coords.length / 2);
    const res = m({
      coords,
      runs: [
        { from: 0, to: mid - 4, names: ['Test Turnpike'] },
        { from: mid + 4, to: coords.length - 1, names: ['Test Turnpike'] },
      ],
    });
    expect(res.charges.filter((c) => c.kind === 'ticket')).toHaveLength(1);
    expect(res.known).toBe(30);
  });

  it('a flagged stretch that matches no facility stays unpriced, never $0', () => {
    const coords = line(-5, 65, 1); // ~110 km north of the turnpike
    const res = m(run(coords, 0, coords.length - 1, ['Mystery Toll Road']));
    expect(res.charges).toHaveLength(1);
    expect(res.charges[0]!.kind).toBe('unidentified');
    expect(res).toMatchObject({ known: 0, complete: false, unpriced: 1 });
  });

  it('a lone interchange near a differently named flagged road is not a use of the facility', () => {
    const coords = line(18, 22, 0.005); // passes within ~600 m of exit 2 only
    const res = m(run(coords, 0, coords.length - 1, ['Other Tollway']));
    expect(res.charges.some((c) => c.kind === 'ticket')).toBe(false);
  });
});

describe('flagged stretch beyond the exit plaza (the router flags whole maneuvers)', () => {
  // the route leaves the Test Turnpike at exit 4 (km 60) and its flags run on along a free road
  const tail = (km: number) => {
    const coords = [...line(-5, 60), ...line(60.5, 60 + km, 0.02)];
    return m(run(coords, 0, coords.length - 1));
  };
  it('up to TOLL_EXIT_TAIL_MAX_M: "No charge" with a note, the route stays fully priced', () => {
    const res = tail(15);
    expect(res.charges.map((c) => c.kind)).toEqual(['ticket', 'no-charge']);
    expect(res.charges[1]!.note).toMatch(/starts at exit 4, where the route leaves the Test Turnpike/);
    expect(res.complete).toBe(true);
  });
  it('longer: unidentified, rate unavailable (never $0)', () => {
    const res = tail(60);
    expect(res.charges.map((c) => c.kind)).toEqual(['ticket', 'unidentified']);
    expect(res.complete).toBe(false);
  });
  it('symmetric before the entry: flags from the start of the run up to where the route gets on', () => {
    const coords = [...line(-40, -0.5, 0.02), ...line(0, 65)];
    const res = m(run(coords, 0, coords.length - 1));
    expect(res.charges.map((c) => c.kind)).toEqual(['no-charge', 'ticket']);
    expect(res.charges[0]!.note).toMatch(/ends at 1, where the route gets on the Test Turnpike/);
  });
});

describe('directional charge points', () => {
  it('charged crossing in the charged direction', () => {
    const coords = line(90, 110, 0, 0.1);
    const res = m({ coords, runs: [] });
    expect(res.charges).toHaveLength(1);
    expect(res.charges[0]).toMatchObject({ kind: 'point', direction: 'eastbound' });
    expect(res.known).toBe(25);
  });

  it('free in the opposite direction', () => {
    const res = m({ coords: line(110, 90, 0, 0.1), runs: [] });
    expect(res.charges).toHaveLength(0);
    expect(res.known).toBe(0);
  });

  it('passing under it on a crossing road or along a parallel road is not charged', () => {
    const under: LngLat[] = [
      [at(100)[0], lat - 0.05],
      [at(100)[0], lat + 0.05],
    ];
    expect(m({ coords: under, runs: [] }).charges).toHaveLength(0);
    expect(m({ coords: line(90, 110, 0.01, 0.1), runs: [] }).charges).toHaveLength(0); // ~1.1 km north
  });

  it('a flagged approach that stops short of the collection point is reported as no charge', () => {
    const coords = line(95, 99.5, 0, 0.1);
    const res = m(run(coords, 0, coords.length - 1, ['Test Bridge']), [bridge]);
    expect(res.charges.map((c) => c.kind)).toEqual(['no-charge']);
    expect(res.complete).toBe(true);
  });

  it('checkTollFree flags a crossed charge point and a road along ≥ 3 interchanges, not a parallel road', () => {
    expect(checkTollFree(line(90, 110, 0, 0.1), [bridge]).free).toBe(false);
    expect(checkTollFree(line(110, 90, 0, 0.1), [bridge]).free).toBe(true);
    expect(checkTollFree(line(-5, 65), [pike]).suspect).toEqual(['Test Turnpike']);
    expect(checkTollFree(line(-5, 65, 0.02), [pike]).free).toBe(true);
  });
});

describe('tollRunsOf', () => {
  const man = (b: number, e: number, toll: boolean, names: string[] = [], exit?: string): TripManeuver => ({
    begin_shape_index: b,
    end_shape_index: e,
    toll,
    street_names: names,
    sign: exit ? { exit_number_elements: [{ text: exit }] } : undefined,
  });

  it('joins adjacent tolled maneuvers, offsets indices and keeps the signed exit', () => {
    const runs = tollRunsOf(
      [
        man(0, 5, false),
        man(5, 9, true, ['A']),
        man(9, 14, true, ['B', 'A']),
        man(14, 16, false, [], '7'),
        man(16, 20, true, ['C']),
        man(20, 22, false),
      ],
      100,
    );
    expect(runs).toEqual([
      { from: 105, to: 114, names: ['A', 'B'], exit: '7' },
      { from: 116, to: 120, names: ['C'] },
    ]);
  });

  it('records a tolled maneuver that takes a signed exit off the tolled road before it as a ramp', () => {
    const runs = tollRunsOf([man(0, 5, true, ['Thruway']), man(5, 50, true, ['Ramp'], '16'), man(50, 60, false)], 0);
    expect(runs).toEqual([{ from: 0, to: 50, names: ['Thruway', 'Ramp'], ramps: [{ from: 5, to: 50, exit: '16' }], exit: '16' }]);
    // an exit sign on the first maneuver of a run is where the route gets on, not a ramp off a tolled road
    expect(tollRunsOf([man(0, 5, false), man(5, 9, true, ['A'], '3')], 0)[0]!.ramps).toBeUndefined();
  });

  it('drops signed ramps the route takes and then comes straight back from onto the same road (a pass-through)', () => {
    // Indiana Toll Road exit 144 in the recorded New Jersey → Chicago route: off at the ramp, back on (QA 2026-12-15)
    const through = tollRunsOf(
      [man(0, 5, true, ['I 80', 'I 90']), man(5, 6, true, [], '144'), man(6, 7, true), man(7, 50, true, ['I 90', 'Indiana Toll Road']), man(50, 60, false)],
      0,
    );
    expect(through).toEqual([{ from: 0, to: 50, names: ['I 80', 'I 90', 'Indiana Toll Road'] }]);
    // a ramp onto a different road stays a ramp (NJ Turnpike 14 → I-78 West)
    const off = tollRunsOf([man(0, 5, true, ['NJTP']), man(5, 6, true, [], '14'), man(6, 50, true, ['I 78']), man(50, 60, false)], 0);
    expect(off[0]!.ramps).toEqual([{ from: 5, to: 6, exit: '14' }]);
  });

  it('ignores an exit sign on a tolled maneuver that stays on the same road (a fork, e.g. ACE at exit 41)', () => {
    const ace = ['ACE', 'Atlantic City Expressway'];
    const runs = tollRunsOf([man(0, 5, true, ace), man(5, 90, true, ace, '41'), man(90, 95, false)], 0);
    expect(runs).toEqual([{ from: 0, to: 90, names: ace }]);
  });

  it('parseTrip leaves tollRuns undefined when the provider sends no maneuvers', () => {
    const d = JSON.parse(readFileSync('tests/fixtures/valhalla-trip.json', 'utf8')) as { trip: TruckTrip };
    const trip = { ...d.trip, legs: d.trip.legs.map((l) => ({ ...l, maneuvers: undefined })) };
    expect(parseTrip(trip).tollRuns).toBeUndefined();
  });
});
