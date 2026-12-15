// The toll build framework (scripts/tolls): class mapping, official fixtures, inventory statuses, OSM parsing.
import { describe, expect, it } from 'vitest';
import { TRACTOR_TRAILER, axleMap, classesFor } from '../../scripts/tolls/classes.mjs';
import { coverageRows } from '../../scripts/tolls/inventory.mjs';
import { fixtureCents } from '../../scripts/tolls/lib.mjs';
import { ADAPTERS } from '../../scripts/tolls/ops/index.mjs';
import { parseOverpass } from '../../scripts/tolls/osm.mjs';
import { allFacilities } from './tollData';

describe('vehicle classes', () => {
  it('a 5-axle tractor-trailer maps to exactly one class for every operator', () => {
    for (const a of ADAPTERS) {
      if (!a.classes) continue;
      expect(classesFor(a.classes, TRACTOR_TRAILER), a.id).toHaveLength(1);
    }
  });
  it('maps each operator scheme onto axles 2..7', () => {
    const map = (id: string) => axleMap(ADAPTERS.find((a) => a.id === id)!.classes!);
    expect(map('new-jersey')).toEqual({ 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '6' });
    expect(map('pennsylvania')).toEqual({ 2: '2H', 3: '3H', 4: '4H', 5: '5H', 6: '6H', 7: '7H' });
    expect(map('ohio')[5]).toBe('5');
  });
  it('rejects an ambiguous scheme and handles weight classes', () => {
    expect(() => axleMap({ scheme: 'x', classes: [{ id: 'a', axles: [5] }, { id: 'b', axles: [5, 6] }] })).toThrow(/5 axles/);
    const byWeight = {
      scheme: 'weight',
      classes: [
        { id: 'light', axles: [2, 3, 4, 5, 6, 7], weightLb: [0, 26000] as [number, number] },
        { id: 'heavy', axles: [2, 3, 4, 5, 6, 7], weightLb: [26001, null] as [number, null] },
      ],
    };
    expect(classesFor(byWeight, TRACTOR_TRAILER)).toEqual(['heavy']);
    expect(axleMap(byWeight)[2]).toBe('light');
  });
});

describe('official fixtures of every adapter', () => {
  const facilities = allFacilities();
  for (const a of ADAPTERS) {
    for (const fx of a.fixtures) {
      it(`${a.id}: ${fx.source}`, () => {
        const f = facilities.find((x) => x.id === fx.facility);
        expect(f, fx.facility).toBeDefined();
        expect(fixtureCents(f!, fx)).toBe(fx.cents);
      });
    }
  }
});

describe('inventory statuses', () => {
  const tiers = [
    { id: 1, tier: '1', part: 'T1-A', planned_status: 'pending' },
    { id: 2, tier: '3', part: 'T3', planned_status: 'local' },
    { id: 3, tier: '—', part: 'OUT', planned_status: 'out-of-scope' },
    { id: 4, tier: '—', part: 'PROHIB', planned_status: 'trucks-prohibited?' },
    { id: 5, tier: 'done/0', part: 'P0', planned_status: 'verified' },
  ];
  const fhwa = [1, 2, 3, 4, 5].map((id) => ({ id, state: 'X', name: `F${id}`, authority: 'A', part: 'TABLE T-1, PART 1', miles: 1 }));
  const extra = [{ id: 'X-1', state: 'Y', name: 'Zone', authority: 'B', source: 'https://example.org/', tier: '1', part: 'T1-D', planned_status: 'pending' }];

  it('takes the facility status where an adapter covers the row, else local/out-of-scope from the tier plan', () => {
    const facilities = [
      { id: 'five', status: 'verified', fhwaIds: [5] },
      { id: 'four', status: 'trucks-prohibited', fhwaIds: [4] },
      { id: 'zone', status: 'pending', fhwaIds: [], extraIds: ['X-1'] },
    ];
    const rows = coverageRows({ fhwa, extra, notes: { 1: 'renamed' }, tiers, facilities });
    expect(rows.map((r) => [r.id, r.status, r.facility])).toEqual([
      [1, 'pending', null],
      [2, 'local', null],
      [3, 'out-of-scope', null],
      [4, 'trucks-prohibited', 'four'],
      [5, 'verified', 'five'],
      ['X-1', 'pending', 'zone'],
    ]);
    expect(rows[0]).toMatchObject({ tier: '1', part: 'T1-A', note: 'renamed' });
    expect(rows[5]).toMatchObject({ part: 'T1-D', source: 'https://example.org/' });
  });
  it('an unconfirmed ban stays pending until a part confirms it', () => {
    const rows = coverageRows({ fhwa, extra: [], notes: {}, tiers, facilities: [] });
    expect(rows.find((r) => r.id === 4)).toMatchObject({ planned: 'trucks-prohibited?', status: 'pending' });
  });
  it('a ban confirmed in the tier plan needs its official rule and becomes the status', () => {
    const ban = { rule: 'No trucks with 3 or more axles.', url: 'https://example.org/rules', checked: '2026-12-15' };
    const confirmed = tiers.map((t) => (t.id === 4 ? { ...t, planned_status: 'trucks-prohibited', ban } : t));
    const rows = coverageRows({ fhwa, extra: [], notes: {}, tiers: confirmed, facilities: [] });
    expect(rows.find((r) => r.id === 4)).toMatchObject({ status: 'trucks-prohibited', facility: null, ban });
    const noRule = tiers.map((t) => (t.id === 4 ? { ...t, planned_status: 'trucks-prohibited' } : t));
    expect(() => coverageRows({ fhwa, extra: [], notes: {}, tiers: noRule, facilities: [] })).toThrow(/ban.url for 4/);
  });
  it('no-truck-toll: the operator\'s rule that never charges a 5-axle truck, recorded in the tier plan (no facility)', () => {
    const noToll = { rule: 'Free when open to all traffic; no tag for large trucks at peak.', url: 'https://example.org/lanes', checked: '2026-12-15' };
    const set = tiers.map((t) => (t.id === 1 ? { ...t, planned_status: 'no-truck-toll', noToll } : t));
    const rows = coverageRows({ fhwa, extra: [], notes: {}, tiers: set, facilities: [] });
    expect(rows.find((r) => r.id === 1)).toMatchObject({ status: 'no-truck-toll', facility: null, noToll });
    const noRule = tiers.map((t) => (t.id === 1 ? { ...t, planned_status: 'no-truck-toll' } : t));
    expect(() => coverageRows({ fhwa, extra: [], notes: {}, tiers: noRule, facilities: [] })).toThrow(/noToll.url for 1/);
  });
  it('every FHWA row needs a tier', () => {
    expect(() => coverageRows({ fhwa, extra: [], notes: {}, tiers: tiers.slice(1), facilities: [] })).toThrow(/FHWA 1/);
  });
});

describe('Overpass replies', () => {
  it('keeps numbered junctions and toll points, sorted', () => {
    const json = {
      elements: [
        { type: 'node', id: 3, lat: 40.1, lon: -75.1, tags: { highway: 'motorway_junction', ref: '10', name: 'B' } },
        { type: 'node', id: 2, lat: 40.0, lon: -75.0, tags: { highway: 'motorway_junction', ref: '9' } },
        { type: 'node', id: 4, lat: 40.2, lon: -75.2, tags: { highway: 'motorway_junction' } },
        { type: 'node', id: 5, lat: 40.3, lon: -75.3, tags: { highway: 'toll_gantry' } },
        { type: 'node', id: 1, lat: 40.4, lon: -75.4, tags: { barrier: 'toll_booth', name: 'Plaza' } },
        { type: 'way', id: 6 },
      ],
    };
    const r = parseOverpass(json);
    expect(r.junctions.map((j) => j.ref)).toEqual(['9', '10']);
    expect(r.junctions[1]).toEqual({ osm: 3, ref: '10', name: 'B', at: [-75.1, 40.1] });
    expect(r.gantries).toEqual([
      { osm: 1, kind: 'booth', name: 'Plaza', at: [-75.4, 40.4] },
      { osm: 5, kind: 'gantry', name: '', at: [-75.3, 40.3] },
    ]);
    expect(parseOverpass(json, { ref: /^9$/ }).junctions).toHaveLength(1);
  });
});
