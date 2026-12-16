import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { checkTollFree, matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part QA: nationwide corridor check (docs/TOLLS.md "Corridor check"). Public Valhalla truck routes (13 ft 6 in,
// 80,000 lb), recorded once on 2026-12-15 (tests/fixtures/valhalla-qa.json). Each expected amount was summed by hand
// from the operators' own schedules or calculators, 5 axles, E-ZPass (issuer "other"), leaving Wed 2026-12-16 10:00 ET.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-qa.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
/** [facility, entry → exit or point, dollars] of every priced or unpriced charge; "No charge" rows left out */
const charges = (k: string, o?: Partial<TollOptions>) =>
  match(k, o)
    .charges.filter((c) => c.kind !== 'no-charge')
    .map((c) => [c.facility?.id ?? c.kind, c.point ? c.point.id : `${c.entry?.id}→${c.exit?.id}`, c.quote?.amount ?? null]);

describe('QA corridors (recorded Valhalla truck routes, official totals summed by hand)', () => {
  it('New Jersey (Carteret) → Chicago: $222.45, Indiana as the nearest (2027) schedule', () => {
    expect(charges('nj-chicago')).toEqual([
      ['nj-turnpike', '12→14', 12.25], // NJTA 2026 class 5, E-ZPass (Wed 10:00 is off-peak, but only NJ E-ZPass gets that column)
      ['drjtbc-delaware-water-gap', 'drjtbc-delaware-water-gap-pa', 32.5], // DRJTBC $6.50 per axle, PA-bound
      ['ohio-turnpike', '218→4', 49.75], // Newton Falls ↔ Swanton $42.50 + Westgate barrier $7.25 (2026 class 5 E-ZPass)
      ['indiana-toll-road', 'OH→IL', 94.15], // Class 5 ETC "Through" (notice effective 2027-01-01)
      ['chicago-skyway', 'skyway-wb', 33.8], // 5 axles off-peak (8 pm–4 am; reached about 22:30 Central)
    ]);
    const m = match('nj-chicago');
    expect(m.known).toBeCloseTo(222.45, 6);
    expect([m.complete, m.estimated]).toEqual([true, 1]);
    // the router flags I-78 west of Turnpike 14 (the maneuver through the exit plaza): explained as "No charge", never
    // priced (QA, see DECISIONS "Tolls QA"); the flagged stretch past the Indiana line belongs to the Skyway crossing
    expect(m.charges.filter((c) => c.kind === 'no-charge').map((c) => c.note)).toEqual([
      expect.stringMatching(/starts at exit 14, where the route leaves the New Jersey Turnpike/),
    ]);
  });

  it('the router leaves the Indiana Toll Road at 144 and comes straight back: one ticket, not a ticket to 144', () => {
    const t = match('nj-chicago').charges.find((c) => c.facility?.id === 'indiana-toll-road')!;
    expect([t.entry?.id, t.exit?.id]).toEqual(['OH', 'IL']);
    expect(t.to - t.from).toBeGreaterThan(150 * 1609);
  });

  it('Boston (South Station) → New York: Mass Pike 134 → 78 $12.80; no New York toll on I-84 / I-684', () => {
    const m = match('boston-nyc');
    expect(m.charges.every((c) => c.facility?.id === 'massdot-turnpike')).toBe(true);
    expect(m.charges).toHaveLength(8); // eight gantries westbound
    expect(m.known).toBeCloseTo(12.8, 6); // five-axle reference, E-ZPass 134 → 78
    expect(match('boston-nyc', { payment: 'plate' }).known).toBeCloseTo(15.2, 6);
    expect(m.complete).toBe(true);
  });

  it('New York (Hunts Point) → Washington: $79.24 via the Thruway, the Delaware Memorial Bridge and US 301', () => {
    expect(charges('nyc-dc')).toEqual([
      ['ny-thruway', '1→15', 0], // no ticket south of Harriman: the gantries below charge
      ['ny-thruway-yonkers', 'yonkers-n', 7.42], // 5H non-NY E-ZPass
      ['ny-thruway-spring-valley', 'spring-valley-n', 24.82], // 5H non-NY E-ZPass, northbound
      ['drba-delaware-memorial-bridge', 'drba-delaware-memorial-bridge-sb', 35], // 5 axles E-ZPass, to Delaware
      ['deldot-sr1', '165B→148', 0], // DelDOT grid: 165 → 148 crosses no plaza (blank cell)
      ['deldot-us301', 'SR 1→Stateline', 12], // DelDOT calculator: SR 1 → DE/MD Stateline, 5 axle E-ZPass
    ]);
    const m = match('nyc-dc');
    expect(m.known).toBeCloseTo(79.24, 6);
    expect(m.complete).toBe(true);
    // the GWB (New York-bound) and the Bay Bridge (eastbound) are not charged in this direction
    expect(m.charges.filter((c) => c.kind === 'no-charge').map((c) => c.facility?.id)).toEqual(['pa-george-washington-bridge', 'mdta-bay-bridge']);
  });

  it('Philadelphia (King of Prussia) → Pittsburgh: two PA Turnpike tickets, $155.76 (the router uses US 30 Breezewood → Bedford)', () => {
    expect(charges('philly-pittsburgh')).toEqual([
      ['pa-turnpike', '326→161', 107.12], // 2026 E-ZPass 5H
      ['pa-turnpike', '146→57', 48.64],
    ]);
    const m = match('philly-pittsburgh');
    expect(m.complete).toBe(true);
    // I-376 Parkway East after exit 57 is flagged because its maneuver starts on the exit plaza's ramp
    expect(m.charges.find((c) => c.kind === 'no-charge')?.note).toMatch(/starts at exit 57, where the route leaves the Pennsylvania Turnpike/);
  });

  it('Chicago → Indianapolis: I-94 and I-65, no tolls; verified free against the loaded tariffs', () => {
    const r = parseTrip(trips['chicago-indy']!);
    expect(r.tollRuns).toEqual([]);
    expect(checkTollFree(r.coordinates, facilities)).toEqual({ free: true, suspect: [] });
  });

  it('Kansas City → Wichita: Kansas Turnpike 217 → 50, transponder $26.93, plate $53.86 (cashless since September 2026)', () => {
    expect(charges('kc-wichita')).toEqual([['kansas-turnpike', '217→50', 26.93]]);
    expect(charges('kc-wichita', { payment: 'cash' })).toEqual([['kansas-turnpike', '217→50', 53.86]]);
    const ez = match('kc-wichita');
    expect([ez.known, ez.unpriced, ez.complete]).toEqual([26.93, 0, true]);
    // a June 2026 trip still gets the 2022 cash chart
    expect(charges('kc-wichita', { payment: 'cash', departure: Date.parse('2026-06-15T10:00:00-05:00') })).toEqual([['kansas-turnpike', '217→50', 36.5]]);
    // I-70 through Kansas City to the Eastern Terminal and Kellogg Avenue after exit 50: the plazas' maneuvers
    const free = match('kc-wichita', { payment: 'cash' }).charges.filter((c) => c.kind === 'no-charge').map((c) => c.note);
    expect(free).toEqual([expect.stringMatching(/ends at 217, where the route gets on/), expect.stringMatching(/starts at exit 50/)]);
  });

  it('Oklahoma City → Tulsa: Turner Turnpike, PIKEPASS $22.12, E-ZPass billed as PlatePay $44.03', () => {
    expect(charges('okc-tulsa')).toEqual([['ota-turner', 'i-35-kilpatrick-tpk→tulsa', 44.03]]);
    expect(charges('okc-tulsa', { transponder: 'pikepass' })).toEqual([['ota-turner', 'i-35-kilpatrick-tpk→tulsa', 22.12]]);
  });
});
