import { describe, expect, it } from 'vitest';
import { WORK } from '../../../src/config';
import { anchorsOf, momentTimes } from '../../../src/work/anchors';
import { gapsOf, piecesOf, type TripSpan } from '../../../src/work/gaps';
import { orderLoads, type OrderedLoad } from '../../../src/work/order';
import { phasesOf, spanOf, statusOf } from '../../../src/work/phases';
import type { Load } from '../../../src/loads/api';
import type { Stop } from '../../../src/trip/types';
import { FIXTURE, load, stop, Z } from './helpers';

const zone = WORK.weekZone;

/** The recorded stops are passed to show they change nothing: a trip's times never come from them. */
function build(loads: Load[], _stops: Stop[], now: number) {
  const anchors = new Map(loads.map((l) => [l.id, anchorsOf(l, null)]));
  const ordered = orderLoads(loads, anchors);
  const spans: TripSpan[] = ordered.dated.map((o) => { const t = momentTimes(o.anchors)!; return { id: o.load.id, startTs: t[0], endTs: t[3] }; });
  return { ordered, gaps: gapsOf(spans, now, zone) };
}

/** I1: trips' phases and the gaps, cut at `now`, tile the time from the first trip's start to `now`. */
function assertTiling(dated: OrderedLoad[], gaps: ReturnType<typeof gapsOf>, now: number): void {
  const spans: [number, number][] = [];
  for (const o of dated) for (const p of phasesOf(o.anchors, now)) if (p.startTs < now) spans.push([p.startTs, Math.min(p.endTs ?? now, now)]);
  for (const g of gaps) spans.push([g.startTs, g.endTs ?? now]);
  spans.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const first = spans[0]![0];
  let at = first;
  for (const [s, e] of spans) {
    expect(s).toBe(at); // touches the one before: nothing left out, nothing counted twice
    expect(e).toBeGreaterThanOrEqual(s);
    at = e;
  }
  expect(at).toBe(now);
  // Gap pieces cover their gap exactly.
  for (const g of gaps) {
    const end = g.endTs ?? now;
    expect(g.pieces.reduce((sum, p) => sum + (p.endTs - p.startTs), 0)).toBe(end - g.startTs);
  }
}

describe('the example of §3.2 (Tuesday, Eastern time)', () => {
  const A = load('A', '12-07-2026 14:00', '12-08-2026 09:00');
  const B = load('B', '12-08-2026 19:00', '12-09-2026 12:00');
  const stops = [
    stop('pickup', '2026-12-07T19:00:00Z', '2026-12-07T21:00:00Z', 'A'),
    stop('delivery', '2026-12-08T14:10:00Z', '2026-12-08T16:40:00Z', 'A'), // unloaded 09:10–10:20, parked at the dock until 11:40
    stop('rest', '2026-12-08T17:20:00Z', '2026-12-08T20:30:00Z'), // the truck stop, 12:20–15:30
    stop('pickup', '2026-12-08T23:45:00Z', '2026-12-09T01:00:00Z', 'B'), // B's shipper at 18:45
  ];
  const now = Z('2026-12-10T12:00:00Z');

  it('without the Delivered tap: A ends at its appointment (09:00), the recorded stops do not move it; the gap is 09:00–19:00', () => {
    const { ordered, gaps } = build([A, B], stops, now);
    const a = ordered.dated[0]!.anchors;
    expect(a.delivery.depart).toEqual({ ts: Z('2026-12-08T14:00:00Z'), src: 'board' });
    expect(gaps[0]).toMatchObject({ fromTripId: 'A', toTripId: 'B', startTs: Z('2026-12-08T14:00:00Z'), endTs: Z('2026-12-09T00:00:00Z') });
    expect(spanOf(ordered.dated[1]!.anchors, now)?.startTs).toBe(Z('2026-12-09T00:00:00Z'));
    assertTiling(ordered.dated, gaps, now);
  });

  it('with Delivered tapped at 10:20: A ends 10:20 and the idling at the dock is between loads', () => {
    const { ordered, gaps } = build([{ ...A, deliveredAt: '2026-12-08T15:20:00.000Z' }, B], stops, now);
    expect(ordered.dated[0]!.anchors.delivery.depart).toEqual({ ts: Z('2026-12-08T15:20:00Z'), src: 'button' });
    expect(gaps[0]).toMatchObject({ startTs: Z('2026-12-08T15:20:00Z'), endTs: Z('2026-12-09T00:00:00Z') });
    assertTiling(ordered.dated, gaps, now);
  });
});

describe('orderLoads', () => {
  it('orders by start and lists a load with no moment apart', () => {
    const loads = [load('late', '12-09-2026 08:00', '12-09-2026 18:00'), load('none', 'asap', null), load('early', '12-07-2026 08:00', '12-07-2026 18:00')];
    const anchors = new Map(loads.map((l) => [l.id, anchorsOf(l, null)]));
    const o = orderLoads(loads, anchors);
    expect(o.dated.map((d) => [d.load.id, d.order])).toEqual([['early', 0], ['late', 1]]);
    expect(o.undated.map((l) => l.id)).toEqual(['none']);
  });

  it('a trip that would start before the previous one ended starts at its end, flagged "times overlap"', () => {
    const loads = [load('one', '12-07-2026 08:00', '12-08-2026 12:00'), load('two', '12-08-2026 06:00', '12-09-2026 12:00')];
    const o = orderLoads(loads, new Map(loads.map((l) => [l.id, anchorsOf(l, null)])));
    const two = o.dated[1]!.anchors;
    expect(two.overlap).toBe(true);
    expect(two.pickup.arrive).toEqual({ ts: Z('2026-12-08T17:00:00Z'), src: 'board' });
    expect(o.dated[0]!.anchors.overlap).toBe(false);
    const { gaps } = build(loads, [], Z('2026-12-10T00:00:00Z'));
    expect(gaps[0]).toMatchObject({ startTs: Z('2026-12-08T17:00:00Z'), endTs: Z('2026-12-08T17:00:00Z'), pieces: [] }); // zero length, empty
  });

  it('a trip wholly inside the previous one keeps its times; the previous one is cut back to its start and flagged', () => {
    const loads = [load('one', '12-07-2026 08:00', '12-09-2026 12:00'), load('two', '12-08-2026 06:00', '12-08-2026 12:00')];
    const o = orderLoads(loads, new Map(loads.map((l) => [l.id, anchorsOf(l, null)])));
    expect(momentTimes(o.dated[1]!.anchors)).toEqual([Z('2026-12-08T11:00:00Z'), Z('2026-12-08T11:00:00Z'), Z('2026-12-08T17:00:00Z'), Z('2026-12-08T17:00:00Z')]);
    expect(o.dated[1]!.anchors.overlap).toBe(false);
    expect(o.dated[0]!.anchors.overlap).toBe(true);
    expect(momentTimes(o.dated[0]!.anchors)).toEqual([Z('2026-12-07T13:00:00Z'), Z('2026-12-07T13:00:00Z'), Z('2026-12-08T11:00:00Z'), Z('2026-12-08T11:00:00Z')]);
  });

  it('a Delivered tapped days later on an old load (owner, 2026-12-16) does not flatten the trips after it', () => {
    // A was picked up Dec 8; Delivered was tapped on it by mistake on Dec 16, after three more loads
    const A = { ...load('A', '12-08-2026 16:00', '12-10-2026 08:00'), pickedUpAt: '2026-12-08T21:00:00.000Z', deliveredAt: '2026-12-16T10:39:00.000Z' };
    const B = load('B', '12-10-2026 12:00', '12-11-2026 08:00');
    const C = load('C', '12-11-2026 12:00', '12-13-2026 08:00');
    const D = load('D', '12-14-2026 12:00', '12-15-2026 20:00');
    const loads = [A, B, C, D];
    const o = orderLoads(loads, new Map(loads.map((l) => [l.id, anchorsOf(l, null)])));
    const own = (l: Load) => momentTimes(anchorsOf(l, null));
    for (const [i, l] of [[1, B], [2, C], [3, D]] as const) {
      expect(momentTimes(o.dated[i]!.anchors)).toEqual(own(l));
      expect(o.dated[i]!.anchors.overlap).toBe(false);
    }
    expect(o.dated[0]!.anchors.overlap).toBe(true);
    expect(momentTimes(o.dated[0]!.anchors)![3]).toBe(Z('2026-12-10T17:00:00Z')); // cut back to B's start
  });
});

describe('phases and status', () => {
  const a = anchorsOf(load('A', '12-08-2026 08:00-10:00', '12-09-2026 14:00-16:00'), null);
  it('three phases that touch, in order', () => {
    const p = phasesOf(a, Z('2026-12-20T00:00:00Z'));
    expect(p.map((x) => [x.kind, x.startTs, x.endTs])).toEqual([
      ['pickup', Z('2026-12-08T13:00:00Z'), Z('2026-12-08T15:00:00Z')],
      ['loaded', Z('2026-12-08T15:00:00Z'), Z('2026-12-09T19:00:00Z')],
      ['delivery', Z('2026-12-09T19:00:00Z'), Z('2026-12-09T21:00:00Z')],
    ]);
  });
  it('the phase under way has no end; the trip has no end', () => {
    const now = Z('2026-12-09T00:00:00Z');
    expect(phasesOf(a, now).map((x) => x.endTs)).toEqual([Z('2026-12-08T15:00:00Z'), null, Z('2026-12-09T21:00:00Z')]);
    expect(spanOf(a, now)).toEqual({ startTs: Z('2026-12-08T13:00:00Z'), endTs: null });
  });
  it('status follows the four moments', () => {
    expect(statusOf(a, Z('2026-12-08T12:00:00Z'))).toBe('booked');
    expect(statusOf(a, Z('2026-12-08T14:00:00Z'))).toBe('at-pickup');
    expect(statusOf(a, Z('2026-12-09T00:00:00Z'))).toBe('loaded');
    expect(statusOf(a, Z('2026-12-09T20:00:00Z'))).toBe('at-delivery');
    expect(statusOf(a, Z('2026-12-09T21:00:00Z'))).toBe('closed');
  });
  it('an undated trip has no phases and is booked', () => {
    const u = anchorsOf(load('U', null, null), null);
    expect(phasesOf(u, 0)).toEqual([]);
    expect(statusOf(u, 0)).toBe('booked');
    expect(spanOf(u, 0)).toBeNull();
  });
});

describe('gaps', () => {
  it('a booked future load: the open gap runs to it and is still running', () => {
    const loads = [load('done', '12-07-2026 08:00', '12-08-2026 12:00'), load('next', '12-12-2026 08:00', '12-13-2026 12:00')];
    const now = Z('2026-12-10T00:00:00Z');
    const { ordered, gaps } = build(loads, [], now);
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({ fromTripId: 'done', toTripId: 'next', endTs: null });
    expect(statusOf(ordered.dated[1]!.anchors, now)).toBe('booked');
    assertTiling(ordered.dated, gaps, now);
  });
  it('with no next load the open gap goes to nobody and runs to now', () => {
    const { gaps } = build([load('done', '12-07-2026 08:00', '12-08-2026 12:00')], [], Z('2026-12-10T00:00:00Z'));
    expect(gaps[0]).toMatchObject({ toTripId: null, endTs: null });
    expect(gaps[0]!.pieces.at(-1)!.endTs).toBe(Z('2026-12-10T00:00:00Z'));
  });
  it('no gap follows a trip under way, and nothing before the first trip counts', () => {
    const { gaps } = build([load('on', '12-07-2026 08:00', '12-12-2026 12:00')], [], Z('2026-12-10T00:00:00Z'));
    expect(gaps).toEqual([]);
  });
  it('a gap over a Monday is cut at Monday 00:00 Eastern into two pieces, one per week', () => {
    const g = { id: 'g', startTs: Z('2026-12-06T20:00:00Z'), endTs: Z('2026-12-07T15:00:00Z') }; // Sun 15:00 → Mon 10:00 EST
    const p = piecesOf(g, zone, 0);
    expect(p.map((x) => [x.weekKey, x.startTs, x.endTs])).toEqual([
      ['2026-11-30', Z('2026-12-06T20:00:00Z'), Z('2026-12-07T05:00:00Z')],
      ['2026-12-07', Z('2026-12-07T05:00:00Z'), Z('2026-12-07T15:00:00Z')],
    ]);
    expect(p[0]).toMatchObject({ gapId: 'g', emptyMiles: null, fuel: { gal: null, method: null } });
  });
  it('a gap over two Mondays has three pieces; the cut follows daylight saving', () => {
    const p = piecesOf({ id: 'g', startTs: Z('2026-10-31T12:00:00Z'), endTs: Z('2026-11-10T12:00:00Z') }, zone, 0);
    expect(p.map((x) => x.weekKey)).toEqual(['2026-10-26', '2026-11-02', '2026-11-09']);
    expect(p[0]!.endTs).toBe(Z('2026-11-02T05:00:00Z')); // EST after Nov 1
  });
});

describe('the fixture (four weeks, nine loads)', () => {
  const { ordered, gaps } = build(FIXTURE.loads, FIXTURE.stops, FIXTURE.now);

  it('I1: trips and gaps tile the time from the first trip\'s start to now', () => {
    assertTiling(ordered.dated, gaps, FIXTURE.now);
  });
  it('lists the undated load apart and orders the rest', () => {
    expect(ordered.undated.map((l) => l.id)).toEqual(['L8']);
    expect(ordered.dated.map((d) => d.load.id)).toEqual(['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L9']);
  });
  it('L4 keeps its appointments though the Logger recorded its stops; L5 overlaps it and starts at its end', () => {
    const l4 = ordered.dated[3]!.anchors, l5 = ordered.dated[4]!.anchors;
    expect(l4.pickup.arrive?.src).toBe('board');
    expect(l4.delivery.depart?.src).toBe('board');
    expect(l5.overlap).toBe(true);
    expect(l5.pickup.arrive?.ts).toBe(l4.delivery.depart?.ts);
  });
  it('L7 ends at the Delivered tap; the open gap runs from it to the booked L9', () => {
    expect(ordered.dated[6]!.anchors.delivery.depart?.src).toBe('button');
    const open = gaps.at(-1)!;
    expect(open).toMatchObject({ fromTripId: 'L7', toTripId: 'L9', endTs: null });
    expect(new Set(open.pieces.map((p) => p.weekKey))).toEqual(new Set(['2026-11-23', '2026-11-30']));
  });
  it('the gap pieces fall in the four weeks, the open gap across Monday Nov 30', () => {
    const keys = new Set(gaps.flatMap((g) => g.pieces.map((p) => p.weekKey)));
    expect(keys).toEqual(new Set(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']));
  });
});
