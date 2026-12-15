import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byAxles, parsePage } from '../../scripts/tolls/ops/card-sound.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', agency: 'other', departure: Date.parse('2026-12-15T10:00:00-05:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-card-sound.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const priced = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration }).charges.map((c) => [
    c.kind === 'unidentified' ? 'unidentified' : c.point?.name,
    c.quote?.amount ?? null,
  ]);
};
// Monroe County Card Sound Toll Authority page excerpt (read 2026-12-15)
describe('Card Sound Road rates', () => {
  const page =
    '<h2>Current Toll Rates</h2><p>The Board of County Commissioners sets the toll rates. As of Oct. 1, 2026, the Card Sound Bridge tolls are as follows:</p>' +
    '<p><strong>SunPass</strong></p><ul><li>$2.18 for two-axle vehicles: cars, pickup trucks, or motorcycles</li><li>$4.17 for three-axles</li><li>$1.39 for each additional axle</li></ul>' +
    '<p><strong>Toll-By-Plate</strong></p><ul><li>$3.28 for two-axle vehicles: cars, pickup trucks, or motorcycles</li><li>$6.27 for three-axles</li><li>$2.09 for each additional axle</li></ul><h2>Toll Discount Programs</h2>';
  it('reads the date and both payment columns', () => {
    expect(parsePage(page)).toEqual({ effective: '2026-10-01', sunpass: [218, 417, 139], plate: [328, 627, 209] });
    expect(() => parsePage(page.replace('Toll-By-Plate', 'Plate'))).toThrow(/Toll-By-Plate/);
  });
  it('three axles, then the additional-axle charge per axle', () => {
    expect(byAxles([218, 417, 139])).toEqual([218, 417, 556, 695, 834, 973]);
  });
});

// Recorded 2026-12-15 (tests/fixtures/valhalla-card-sound.json): Florida City ↔ Key Largo over Card Sound Road, 5 axles.
describe('Card Sound Road (recorded Valhalla truck routes)', () => {
  it('one toll each way: $6.95 SunPass, $10.45 Toll-By-Plate', () => {
    expect(priced('card-sound-sb')).toEqual([['Card Sound Road toll', 6.95]]);
    expect(priced('card-sound-nb')).toEqual([['Card Sound Road toll', 6.95]]);
    expect(priced('card-sound-sb', { payment: 'plate' })).toEqual([['Card Sound Road toll', 10.45]]);
  });
});
