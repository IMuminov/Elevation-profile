import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { joinRuns, parseTrip, type TruckTrip } from '../../src/routing/trip';
import { checkTollFree, matchTolls } from '../../src/tolls/match';
import type { TollRun } from '../../src/types';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part QA-3: the Tier 1 checks left open by QA and QA-2 (docs/TOLLS.md "Open checks (Part QA-3)"). Public Valhalla truck
// routes (13 ft 6 in, 80,000 lb) recorded 2026-12-16 (tests/fixtures/valhalla-qa3.json); 5 axles, E-ZPass (issuer
// "other"), leaving Wed 2026-12-16 10:00 ET.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-qa3.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const matchTrip = (t: TruckTrip, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(t);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const charges = (t: TruckTrip, o?: Partial<TollOptions>) =>
  matchTrip(t, o)
    .charges.filter((c) => c.kind !== 'no-charge')
    .map((c) => [c.facility?.id ?? c.kind, c.point ? c.point.id : `${c.entry?.id}→${c.exit?.id}`, c.quote?.amount ?? null, c.quote?.status]);

describe('a stop on a toll road (joinRuns)', () => {
  const run = (from: number, to: number, names: string[], exit?: string): TollRun => ({ from, to, names, ...(exit ? { exit } : {}) });
  it('joins the run that ends at the stop with the one that starts there', () => {
    const runs = [run(0, 5, ['A']), run(10, 20, ['ICC'])];
    joinRuns(runs, [run(20, 30, ['ICC', 'MD 200'], '19'), run(40, 45, ['B'])], 20);
    expect(runs).toEqual([run(0, 5, ['A']), run(10, 30, ['ICC', 'MD 200'], '19'), run(40, 45, ['B'])]);
  });
  it('keeps runs apart when the stop is off the toll road', () => {
    const runs = [run(10, 18, ['ICC'], '10')];
    joinRuns(runs, [run(25, 30, ['ICC'])], 20);
    expect(runs).toHaveLength(2);
    expect(runs[0]!.exit).toBe('10');
  });
});

describe('QA-3 Tier 1 checks (recorded routes)', () => {
  it('ICC Gaithersburg → Laurel with two stops on the ICC: one trip 3 → 19, 15.74 mi × $1.02 off-peak = $16.06', () => {
    // MDTA's ICC page: 2-axle $0.17 / mile off-peak, 5 axles 6× (T1-F3); rounded up to the cent
    expect(charges(trips['icc-gaithersburg-laurel']!)).toEqual([['mdta-icc', '3→19', 16.06, 'estimated']]);
    expect(matchTrip(trips['icc-gaithersburg-laurel']!).complete).toBe(true);
  });
  it('I-4 Connector from the west on I-4 to the east Selmon: the Z movement ($2.28), then the Selmon east plaza', () => {
    // FTE map: Z = to/from the west on I-4 and the east on the Selmon Expressway
    const c = charges(trips['i4-connector-tampa-lakeland']!);
    expect(c[0]).toEqual(['fl-i4-connector', 'fl-i4-connector-0-4-mainline-plaza-z-move-2', 2.28, 'verified']);
    expect(c.map((x) => x[0])).toEqual(['fl-i4-connector', 'thea-selmon']);
  });
  it.each(['denver-fortcollins', 'denver-silverthorne'])('%s: Colorado express lanes are separate roads, no flags, verified free', (k) => {
    const r = parseTrip(trips[k]!);
    expect(r.tollRuns).toEqual([]);
    expect(checkTollFree(r.coordinates, facilities)).toEqual({ free: true, suspect: [] });
  });
});

describe('NJ Turnpike Eastern Spur 17 → 18E (Secaucus → Midtown, tests/fixtures/valhalla-crz.json)', () => {
  const trip = (JSON.parse(readFileSync('tests/fixtures/valhalla-crz.json', 'utf8')) as { trip: TruckTrip }).trip;
  it('18E sits where the tolled spur ends in Ridgefield Park; the trip pays the Interchange 17 toll ($8.13 class 5 E-ZPass)', () => {
    const c = charges(trip).filter((x) => x[0] === 'nj-turnpike');
    expect(c).toEqual([['nj-turnpike', '17→18E', 8.13, 'estimated']]);
    const r = matchTrip(trip);
    expect(r.charges.filter((x) => x.kind === 'unidentified')).toEqual([]);
    expect(r.complete).toBe(true);
  });
});
