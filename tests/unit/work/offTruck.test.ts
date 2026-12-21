// A truck breaks down; the owner drives a rental car to another truck, then drives that truck empty to the next pickup
// (owner, 2026-12-20). The rental drive is cut out of the recording: no truck miles, hours or deadhead from it; the
// empty drive in the new truck counts. MPG is never measured across the truck change. Everything is made up.
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { fillupIntervals } from '../../../src/trip/intervals';
import { cutHoles, offMs, withoutOffTruck } from '../../../src/work/offTruck';
import { trackOf } from '../../../src/work/trackTrip';
import { hoursTotalS, weekHours } from '../../../src/work/weekHours';
import { buildFacts, lngFor } from './factsKit';
import { Z } from './helpers';

const LAT = 38;
// Monday Dec 14, 2026 (Eastern week): 100 mi in the old truck, broken down 6 h, 300 mi in a rental car, then the new
// truck picked up and 200 mi driven in it
const start = -112;
const facts = buildFacts({
  start: '2026-12-15T15:00:00Z', lng: start, lat: LAT, zones: [['2026-12-15T00:00:00Z', 'America/Denver']],
  legs: [
    { drive: start + lngFor(100, LAT), until: '2026-12-15T17:00:00Z' },
    { stand: true, until: '2026-12-15T23:00:00Z' },
    { drive: start + lngFor(400, LAT), until: '2026-12-16T04:00:00Z' }, // the rental car
    { stand: true, until: '2026-12-16T05:00:00Z' },
    { drive: start + lngFor(600, LAT), until: '2026-12-16T09:00:00Z' },
  ],
});
const off = [{ fromTs: Z('2026-12-15T23:00:00Z'), toTs: Z('2026-12-16T04:00:00Z') }];
const all = { fromTs: Z('2026-12-15T15:00:00Z'), toTs: Z('2026-12-16T09:00:00Z') };

describe('times not in the truck', () => {
  it('offMs: the part of a span inside them', () => {
    expect(offMs(off, Z('2026-12-15T22:00:00Z'), Z('2026-12-16T00:00:00Z'))).toBe(3_600_000);
    expect(offMs(off, Z('2026-12-16T05:00:00Z'), Z('2026-12-16T06:00:00Z'))).toBe(0);
  });
  it('cutHoles: a hole across one is cut at its edges, its moved metres shared by time', () => {
    const h = cutHoles([{ fromTs: Z('2026-12-15T22:00:00Z'), toTs: Z('2026-12-16T05:00:00Z'), movedM: 7000 }], off);
    expect(h).toEqual([
      { fromTs: Z('2026-12-15T22:00:00Z'), toTs: Z('2026-12-15T23:00:00Z'), movedM: 1000 },
      { fromTs: Z('2026-12-16T04:00:00Z'), toTs: Z('2026-12-16T05:00:00Z'), movedM: 1000 },
    ]);
  });
  it('withoutOffTruck: nothing changes without any', () => {
    expect(withoutOffTruck(facts, [])).toEqual(facts);
  });
  it('the rental drive is no truck miles; the truck before and after it still are', () => {
    const before = trackOf({ facts, places: [], fillups: [] })!.gps(all.fromTs, all.toTs)!;
    const after = trackOf({ facts, places: [], fillups: [], offTruck: off })!;
    expect(before.miles).toBeCloseTo(600, -1);
    const g = after.gps(all.fromTs, all.toTs)!;
    expect(g.miles).toBeCloseTo(300, -1);
    // the time not in the truck is not missing recording
    expect(g.coverage).toBeGreaterThan(0.95);
    expect(after.gps(off[0]!.fromTs, off[0]!.toTs)).toBeNull();
    // nothing in it is driving or "not recorded"
    const t = after.time(off[0]!.fromTs, off[0]!.toTs);
    expect(t.movingS ?? 0).toBe(0);
    expect(t.unrecordedS ?? 0).toBe(0);
  });
  it('the week has the 5 h not in the truck as its own class, and still adds up', () => {
    const track = trackOf({ facts, places: [], fillups: [], offTruck: off })!;
    const now = Z('2026-12-25T00:00:00Z');
    const piece = { startTs: Z('2026-12-15T05:00:00Z'), endTs: Z('2026-12-21T05:00:00Z') };
    const pieces = [{ ...piece, gapId: 'gap:x', weekKey: '2026-12-14', emptyMiles: null, time: track.time(piece.startTs, piece.endTs) }];
    const h = weekHours('2026-12-14', [], pieces as never, now, track.time, off);
    expect(h.offTruckS).toBe(5 * 3600);
    expect(h.emptyDrivingS).toBeCloseTo(6 * 3600, -2);
    expect(hoursTotalS(h)).toBe(168 * 3600);
  });
});

describe('a truck change between two fill-ups', () => {
  const fill = (id: string, iso: string, dash: number | null): Fillup => ({
    id, gallons: 100, pricePerGal: 3.5, totalUsd: 350, retailPerGal: null, receiptNo: null, odometer: dash,
    when: iso, whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: '',
  });
  const fills = [fill('a', '2026-12-10T12:00:00Z', null), fill('b', '2026-12-14T12:00:00Z', 650), fill('c', '2026-12-18T12:00:00Z', 700)];
  it('has no MPG and is never used; the intervals around it are measured as before', () => {
    const [ab, bc] = fillupIntervals(fills, [], 'UTC', [Z('2026-12-16T00:00:00Z')]);
    expect(ab!.mpgSource).toBe('odometer');
    expect(bc!.mpg).toBeNull();
    expect(bc!.mpgSource).toBeNull();
    expect(bc!.usable).toBe(false);
    expect(bc!.gallonsMeasured).toBe(100); // the fuel was still bought
    expect(bc!.flags.map((f) => f.kind)).toEqual(['truck-change']);
    expect(fillupIntervals(fills, [], 'UTC', [])[1]!.mpgSource).toBe('odometer');
  });
});
