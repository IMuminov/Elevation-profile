import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { checkTollFree, matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// Part QA-2: Tier 2 corridor check (docs/TOLLS.md "Corridor check (Part QA-2)"). Public Valhalla truck routes (13 ft 6 in,
// 80,000 lb), recorded once on 2026-12-16 (tests/fixtures/valhalla-qa2.json). Each expected amount was summed by hand from
// the operators' own schedules, 5 axles, E-ZPass (issuer "other"), leaving Wed 2026-12-16 10:00 ET, as in Part QA.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-qa2.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const match = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
/** [facility, point, dollars] of every charge that is not "No charge" */
const charges = (k: string, o?: Partial<TollOptions>) =>
  match(k, o)
    .charges.filter((c) => c.kind !== 'no-charge')
    .map((c) => [c.facility?.id ?? c.kind, c.point ? c.point.id : `${c.entry?.id}→${c.exit?.id}`, c.quote?.amount ?? null]);
const free = (k: string) => {
  const r = parseTrip(trips[k]!);
  return { runs: r.tollRuns, check: checkTollFree(r.coordinates, facilities) };
};

describe('QA-2 corridors (recorded Valhalla truck routes, official totals summed by hand)', () => {
  it('Dallas → Houston (downtown to downtown): I-45, no tolls, verified free', () => {
    expect(free('dallas-houston')).toEqual({ runs: [], check: { free: true, suspect: [] } });
  });

  it('Plano → Port Houston: Hardy Toll Road North and South plazas, $8.40 each without a Texas tag, $7.00 with one', () => {
    expect(charges('plano-port-houston')).toEqual([
      ['hctra-hardy', 'hctra-hardy-toll-rd-north-hardy-plaza-gantry-south-ez-tag-only-tolling-zone', 8.4], // AxleRate5NoTAG
      ['hctra-hardy', 'hctra-hardy-toll-rd-hardy-south-plaza-gantry-south-ez-tag-only-tolling-zone', 8.4],
    ]);
    expect(match('plano-port-houston').complete).toBe(true);
    expect(match('plano-port-houston', { transponder: 'txtag' }).known).toBeCloseTo(14, 6); // AxleRate5 $7.00 × 2
  });

  it('Round Rock → San Antonio: I-35, no tolls (the router does not choose SH 130 by itself)', () => {
    expect(free('austin-sanantonio')).toEqual({ runs: [], check: { free: true, suspect: [] } });
  });

  it('Georgetown → San Antonio over SH 130 (via Skyline): $104.44 Pay by Mail, $80.04 TxTag = the concession’s posted I-35 → I-10 trip', () => {
    expect(charges('austin-sanantonio-sh130')).toEqual([
      ['txdot-sh130', 'txdot-sh130-h13-mustc-2', 13.44], // TxDOT non-tag: tag $8.96 × 1.5
      ['txdot-sh130', 'txdot-sh130-h13-camro-2', 13.44],
      ['txdot-sh130', 'txdot-sh130-h13-deckc-1', 13.44],
      ['txdot-sh130', 'txdot-sh130-h13-aport-1', 13.44],
      ['sh130-concession', 'sh130c-skyline-plaza-1', 17.12], // Class D Pay by Mail
      ['sh130-concession', 'sh130c-bluebonnet-plaza-1', 33.56],
    ]);
    expect(match('austin-sanantonio-sh130').known).toBeCloseTo(104.44, 6);
    expect(match('austin-sanantonio-sh130', { transponder: 'txtag' }).known).toBeCloseTo(80.04, 6);
  });

  it('Miami → Orlando: Florida’s Turnpike Golden Glades → I-4 $43.38 and CFX Mills Avenue $0.70, $44.08', () => {
    expect(charges('miami-orlando')).toEqual([
      ['fl-turnpike', 'fl-turnpike-0x-golden-glades-plaza-2', 4.64], // FTE South Florida, SunPass 5 axles
      ['fl-turnpike', 'fl-turnpike-65-pompano-beach-plaza-1', 4.64],
      ['fl-turnpike', 'fl-turnpike-88-lantana-plaza-1', 1.5],
      ['fl-turnpike', 'fl-turnpike-96-forest-blvd-plaza-2', 0.9], // FTE South Central Florida, MP 88 – 236
      ['fl-turnpike', 'fl-turnpike-98-belvedere-plaza-2', 0.7],
      ['fl-turnpike', 'fl-turnpike-104-45th-street-plaza-1', 1.75],
      ['fl-turnpike', 'fl-turnpike-108-pga-blvd-plaza-1', 0.7],
      ['fl-turnpike', 'fl-turnpike-113-jupiter-plaza-1', 1.5],
      ['fl-turnpike', 'fl-turnpike-133-stuart-plaza-2', 3.7],
      ['fl-turnpike', 'fl-turnpike-138-becker-road-plaza-2', 1.1],
      ['fl-turnpike', 'fl-turnpike-141-port-st-lucie-plaza-2', 0.9],
      ['fl-turnpike', 'fl-turnpike-150-midway-road-plaza-1', 2.15],
      ['fl-turnpike', 'fl-turnpike-154-fort-pierce-plaza-1', 8.85],
      ['fl-turnpike', 'fl-turnpike-236-three-lakes-plaza-1', 10.35],
      ['cfx-sr408', 'cfx-sr408-mills-avenue-1', 0.7], // CFX chart July 1, 2026, E-ZPass column
    ]);
    const m = match('miami-orlando');
    expect(m.known).toBeCloseTo(44.08, 6);
    expect(m.complete).toBe(true);
  });

  it('Oakland → San Francisco: Bay Bridge westbound, 5 axles $30.50 (BATA 2026)', () => {
    expect(charges('oakland-sf')).toEqual([['bata-bay-bridge', 'bata-bay-bridge-wb', 30.5]]);
  });

  it('Norfolk → Richmond: no toll for a truck; the High Rise Bridge express-lane flag is "No charge" (QA-3 lane rule)', () => {
    // OSM tags the whole I-64 roadway at the High Rise Bridge toll=yes for its HOV/express lane, which tractor-trailers
    // may not use (VDOT); kind 'lane' facility X-35 explains the flag (DECISIONS "Tolls QA-3")
    const m = match('norfolk-richmond');
    expect(m.charges.map((c) => [c.kind, c.facility?.id])).toEqual([['no-charge', 'hampton-roads-express-lanes']]);
    expect(m.charges[0]!.note).toMatch(/Tractor trailer trucks are not permitted on the HOV lanes in the Hampton Roads area/);
    expect([m.known, m.complete]).toEqual([0, true]);
  });

  it('Norfolk → Portsmouth: the router takes VA 337, the South Norfolk Jordan Bridge, $7.30 off-peak (not "No charge at Midtown Tunnel")', () => {
    expect(charges('norfolk-portsmouth')).toEqual([['snjb', 'snjb-wb', 7.3]]);
    expect(match('norfolk-portsmouth', { departure: Date.parse('2026-12-16T08:00:00-05:00') }).known).toBeCloseTo(13.6, 6);
    expect(match('norfolk-portsmouth', { payment: 'plate' }).known).toBeCloseTo(12.8, 6); // + $5.50 pay by mail
    expect(match('norfolk-portsmouth').charges.some((c) => c.facility?.id === 'elizabeth-river-tunnels')).toBe(false);
  });

  it('Niceville → Destin: the router goes round by Fort Walton Beach, not over the Mid-Bay Bridge; free is correct for it', () => {
    expect(free('niceville-destin')).toEqual({ runs: [], check: { free: true, suspect: [] } });
  });
});
