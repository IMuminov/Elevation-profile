import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// T2-F6, Colorado express lanes. Trucks (4+ axles) may use them for the toll + $25.00 per zone, except the I-70
// Mountain Express Lanes (X-32: more than two axles banned). The lanes are optional ("Travelers are never forced to
// pay a toll", CDOT) and in OSM they are hov=designated ways or lanes of the general carriageway, so no facility and
// no charge points: 24, 337, X-8 and Central 70 (X-33) stay pending with the published rates in their `deferred` note.
// Recorded 2026-12-16 (tests/fixtures/valhalla-t2f6.json): 5-axle dry van, public Valhalla truck router, along every
// corridor (C-470 both ways, US 36 both ways, I-25 North Denver ↔ Fort Collins, I-25 South Gap, Central 70, I-70
// Georgetown ↔ Idaho Springs). The router keeps the truck on the general lanes: no toll stretch, no charge.
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2f6.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const facilities = allFacilities();
const peak: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-16T07:30:00-07:00') };
const coverage = JSON.parse(readFileSync('docs/tolls-coverage.json', 'utf8')) as Array<{ id: number | string; status: string; facility: string | null }>;

describe('T2-F6 Colorado express lanes', () => {
  it('24, 337, X-8 and X-33 are pending and X-32 (I-70 Mountain Express Lanes) is trucks-prohibited, none with a facility', () => {
    for (const id of [24, 337, 'X-8', 'X-33']) expect(coverage.find((r) => r.id === id)).toMatchObject({ status: 'pending', facility: null });
    expect(coverage.find((r) => r.id === 'X-32')).toMatchObject({ status: 'trucks-prohibited', facility: null });
  });
  for (const k of ['c470-wb', 'c470-eb', 'us36-wb', 'us36-eb', 'i25n-nb', 'i25n-sb', 'i25s-sb', 'c70-eb', 'i70m-eb', 'i70m-wb']) {
    it(`${k} at the morning peak: no toll stretch and no charge`, () => {
      const r = parseTrip(trips[k]!);
      expect(r.tollRuns ?? []).toEqual([]);
      const m = matchTolls({ coords: r.coordinates, runs: r.tollRuns ?? [], facilities, options: peak, duration: r.duration });
      expect(m.charges).toEqual([]);
    });
  }
});
