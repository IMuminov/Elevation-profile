import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// T2-F4, Minnesota E-ZPass lanes (FHWA 113): coverage status `no-truck-toll`, no facility and no charge points
// (MnDOT: free when "open to all traffic"; large trucks get no tag, so they cannot use the lanes when tolled).
// Recorded 2026-12-15 (tests/fixtures/valhalla-t2f4.json): 5-axle dry van, public Valhalla truck router, along the
// three corridors with E-ZPass lanes (I-394 from Hwy 101 into downtown, past the reversible lanes; I-35W south metro;
// I-35E north of St. Paul). The router keeps the truck on the general lanes: no toll stretch, no charge.
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2f4.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const facilities = allFacilities();
const peak: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T07:30:00-06:00') };
const coverage = JSON.parse(readFileSync('docs/tolls-coverage.json', 'utf8')) as Array<{ id: number | string; status: string; facility: string | null }>;

describe('T2-F4 Minnesota E-ZPass lanes', () => {
  it('coverage row 113 is no-truck-toll, with no facility', () => {
    expect(coverage.find((r) => r.id === 113)).toMatchObject({ status: 'no-truck-toll', facility: null });
  });
  for (const k of ['i394-eb', 'i35w-nb', 'i35e-nb']) {
    it(`${k} at the morning peak: no toll stretch and no charge`, () => {
      const r = parseTrip(trips[k]!);
      expect(r.tollRuns ?? []).toEqual([]);
      const m = matchTolls({ coords: r.coordinates, runs: r.tollRuns ?? [], facilities, options: peak, duration: r.duration });
      expect(m.charges).toEqual([]);
    });
  }
});
