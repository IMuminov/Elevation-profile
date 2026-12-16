import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hctraParts } from '../../scripts/tolls/ops/hctra.mjs';
import { parseTrip, type TruckTrip } from '../../src/routing/trip';
import { matchTolls } from '../../src/tolls/match';
import type { TollOptions } from '../../src/tolls/types';
import { allFacilities } from './tollData';

// One feature as HCTRA's system map service returns it (rates in dollars).
const feature = (o: Record<string, unknown> = {}) => ({
  main: false,
  attributes: {
    Toll_Road: 'Hardy Toll Rd', Name: 'Aldine Bender', TrafficDirection: 'North', OnlineMapType: 'Paid Off Ramp',
    EZ_Rate: 1.5, OtherTAG2AxleRate: 1.75, AxleRate3: 3, AxleRate4: 4, AxleRate5: 5, AxleRate6: 6, AxleRate7: 7, AxleRate8: 8,
    NoTAG: 2.1, AxleRate3NoTAG: 3.6, AxleRate4NoTAG: 4.8, AxleRate5NoTAG: 6, AxleRate6NoTAG: 7.2, AxleRate7NoTAG: 8.4, AxleRate8NoTAG: 9.6,
    ...o,
  },
});
const KEY = 'Hardy Toll Rd | Aldine Bender | North | Paid Off Ramp';
const AT = { at: [-95.35, 29.9], bearing: 10, radiusM: 10 };

describe('HCTRA service → facilities', () => {
  it('tag and non-tag columns in cents, axles 2–7; other agencies\' roads skipped', () => {
    const p = hctraParts([feature(), feature({ Toll_Road: 'Grand Parkway' })], { [KEY]: AT });
    expect(p['hctra-hardy']!.points).toEqual([{ id: expect.stringMatching(/^hctra-hardy-toll-rd-aldine-bender/), name: 'Aldine Bender (northbound, off ramp)', ...AT }]);
    const [id] = Object.keys(p['hctra-hardy']!.rates);
    expect(p['hctra-hardy']!.rates[id!]).toEqual({ '*': { tag: [175, 300, 400, 500, 600, 700], nontag: [210, 360, 480, 600, 720, 840] } });
  });
  it('a location with no position fails the build; an unplaced one is listed, not charged', () => {
    expect(() => hctraParts([feature()], {})).toThrow(/re-run node scripts\/tolls\/hctra-geometry/);
    const p = hctraParts([feature()], { [KEY]: { unplaced: 'no OSM toll gantry within 40 m' } });
    expect(p['hctra-hardy']).toMatchObject({ points: [], unplaced: ['Aldine Bender (northbound, off ramp)'] });
  });
  it('a missing 5-axle tag rate fails the build', () => {
    expect(() => hctraParts([feature({ AxleRate5: null })], { [KEY]: AT })).toThrow(/5-axle/);
  });
});

// Recorded 2026-12-16 (tests/fixtures/valhalla-t2b4.json): 5-axle dry van, public Valhalla truck router.
const facilities = allFacilities();
const base: TollOptions = { axles: 5, payment: 'ezpass', transponder: 'txtag', agency: 'other', departure: Date.parse('2026-12-16T10:00:00-06:00') };
const { trips } = JSON.parse(readFileSync('tests/fixtures/valhalla-t2b4.json', 'utf8')) as { trips: Record<string, TruckTrip> };
const run = (k: string, o: Partial<TollOptions> = {}) => {
  const r = parseTrip(trips[k]!);
  return matchTolls({ coords: r.coordinates, runs: r.tollRuns!, facilities, options: { ...base, ...o }, duration: r.duration });
};
const priced = (k: string, o: Partial<TollOptions> = {}) => run(k, o).charges.map((c) => [c.point?.name ?? null, c.quote?.amount ?? null]);

describe('T2-B4 HCTRA (recorded Valhalla truck routes)', () => {
  it('Ship Channel bridge southbound, leaving at Fairmont Pkwy: bridge $8 (= HCTRA\'s rate page) + the paid off ramp', () => {
    expect(priced('ship-channel-sb')).toEqual([['Dr. Richard A. Tapia Bridge (southbound)', 8], ['Fairmont Pkwy Genoa- Red Bluff (southbound, off ramp)', 5]]);
    expect(run('ship-channel-sb').complete).toBe(true);
  });
  it('Sam Houston west side southbound: one main-lane plaza', () => {
    expect(priced('beltway-west-sb')).toEqual([['Sam Houston South Plaza (southbound)', 7]]);
  });
  it('Hardy Toll Road through: two main-lane plazas, none of the ramp gantries beside the main lanes', () => {
    expect(priced('hardy-nb')).toEqual([['Hardy South Plaza (northbound)', 7], ['North Hardy Plaza (northbound)', 7]]);
  });
  it('Westpark westbound into Fort Bend: the Beltway connector ramp, Wilcrest, then FBCTRA\'s gantries', () => {
    expect(priced('westpark-wb')).toEqual([
      ['Westpark Tollway (Eastbound and Westbound) (northbound, off ramp)', 2],
      ['Wilcrest West Mainlane (westbound)', 7],
      ['Westmoor', 3.36],
      ['Peek', 3.36],
    ]);
  });
  it('Tomball Tollway: the main-lane gantry, and the FM 2920 on ramp where the route rejoins from the frontage road', () => {
    expect(priced('tomball-nb')).toEqual([['Tomball Tollway (northbound)', 7], ['FM2920 (northbound, on ramp)', 3]]);
    expect(run('tomball-nb').complete).toBe(true);
  });
  it('no tag: HCTRA\'s non-tag column', () => {
    expect(priced('hardy-nb', { payment: 'plate', transponder: 'none' })).toEqual([['Hardy South Plaza (northbound)', 8.4], ['North Hardy Plaza (northbound)', 8.4]]);
  });
});
