import { describe, expect, it } from 'vitest';
import { anchorsOf, momentTimes, runForward } from '../../../src/work/anchors';
import { load, stop, Z } from './helpers';

// Owner, 2026-12-16: a trip's times come only from the owner: a hand correction, the Picked up / Delivered time (bot or
// app), else the load's own appointment times as sent to the bot. Never from the Trip Logger's recording.

// Eastern standard time in December: 08:00 local = 13:00Z.
const L = load('A', '12-08-2026 08:00-10:00', '12-09-2026 14:00-16:00');
const EDIT = { v: 1 as const, pickupTs: Z('2026-12-08T12:00:00Z'), pickupEndTs: Z('2026-12-08T15:00:00Z'), deliveryTs: Z('2026-12-09T19:00:00Z'), deliveryEndTs: Z('2026-12-09T22:00:00Z') };
const TAPS = { pickedUpAt: '2026-12-08T14:45:00.000Z', deliveredAt: '2026-12-09T21:00:00.000Z' };

describe('Arrived at the shipper (the trip starts)', () => {
  it('1st: a time corrected by hand', () => {
    expect(anchorsOf(L, EDIT).pickup.arrive).toEqual({ ts: EDIT.pickupTs, src: 'override' });
  });
  it('2nd: the pickup appointment\'s start', () => {
    expect(anchorsOf(L, null).pickup.arrive).toEqual({ ts: Z('2026-12-08T13:00:00Z'), src: 'board' });
  });
  it('3rd: the "left the shipper" moment', () => {
    const noPickupDate = load('A', null, '12-09-2026 14:00');
    const a = anchorsOf({ ...noPickupDate, ...TAPS }, null);
    expect(a.pickup.arrive).toEqual({ ts: Z(TAPS.pickedUpAt), src: 'button' });
    expect(a.pickup.depart).toEqual(a.pickup.arrive);
  });
});

describe('Left the shipper', () => {
  it('1st: corrected by hand, above a tap', () => {
    expect(anchorsOf({ ...L, ...TAPS }, EDIT).pickup.depart).toEqual({ ts: EDIT.pickupEndTs, src: 'override' });
  });
  it('2nd: the Picked up time (bot or app), above the appointment', () => {
    expect(anchorsOf({ ...L, ...TAPS }, null).pickup.depart).toEqual({ ts: Z(TAPS.pickedUpAt), src: 'button' });
  });
  it('3rd: the pickup appointment\'s end', () => {
    expect(anchorsOf(L, null).pickup.depart).toEqual({ ts: Z('2026-12-08T15:00:00Z'), src: 'board' });
  });
  it('3rd: the appointment\'s start when it has no end (one time, or a date alone)', () => {
    expect(anchorsOf(load('A', '12-08-2026 08:00', null), null).pickup.depart).toEqual({ ts: Z('2026-12-08T13:00:00Z'), src: 'board' });
    expect(anchorsOf(load('A', '12-08-2026', null), null).pickup.depart).toEqual({ ts: Z('2026-12-08T05:00:00Z'), src: 'board' });
  });
  it('an unreadable tap is skipped', () => {
    expect(anchorsOf({ ...L, pickedUpAt: 'not a time' }, null).pickup.depart?.src).toBe('board');
  });
  it('no time anywhere: none is made up from the loaded miles', () => {
    expect(anchorsOf(load('A', null, '12-09-2026 14:00'), null).pickup.depart).toBeNull();
  });
});

describe('Arrived at the receiver', () => {
  it('1st: corrected by hand', () => {
    expect(anchorsOf(L, EDIT).delivery.arrive).toEqual({ ts: EDIT.deliveryTs, src: 'override' });
  });
  it('2nd: the delivery appointment\'s start', () => {
    expect(anchorsOf(L, null).delivery.arrive).toEqual({ ts: Z('2026-12-09T19:00:00Z'), src: 'board' });
  });
  it('3rd: the "left the receiver" moment', () => {
    const a = anchorsOf({ ...load('A', '12-08-2026 08:00', null), ...TAPS }, null);
    expect(a.delivery.arrive).toEqual({ ts: Z(TAPS.deliveredAt), src: 'button' });
  });
});

describe('Left the receiver (the trip ends)', () => {
  it('1st: corrected by hand, above a tap', () => {
    expect(anchorsOf({ ...L, ...TAPS }, EDIT).delivery.depart).toEqual({ ts: EDIT.deliveryEndTs, src: 'override' });
  });
  it('2nd: the Delivered time (bot or app)', () => {
    expect(anchorsOf({ ...L, ...TAPS }, null).delivery.depart).toEqual({ ts: Z(TAPS.deliveredAt), src: 'button' });
  });
  it('3rd: the delivery appointment\'s end, else its start', () => {
    expect(anchorsOf(L, null).delivery.depart).toEqual({ ts: Z('2026-12-09T21:00:00Z'), src: 'board' });
    expect(anchorsOf(load('A', null, '12-09-2026 14:00'), null).delivery.depart).toEqual({ ts: Z('2026-12-09T19:00:00Z'), src: 'board' });
  });
  it('4th: a statement\'s date at noon (Eastern) when the load has no dates', () => {
    const a = anchorsOf(load('A', 'asap', null), null, { statementDate: '2026-12-08' });
    expect(a.delivery.depart).toEqual({ ts: Z('2026-12-08T17:00:00Z'), src: 'statement' });
    expect(momentTimes(a)).toEqual(Array(4).fill(Z('2026-12-08T17:00:00Z')));
  });
  it('the statement is not used when the load has a date of its own', () => {
    expect(anchorsOf(load('A', '12-08-2026 08:00', null), null, { statementDate: '2026-12-01' }).delivery.depart).toBeNull();
  });
});

describe('times out of order', () => {
  it('a moment earlier than the one before it is set to it and the trip is flagged', () => {
    const tapTooEarly = { ...L, deliveredAt: '2026-12-08T14:00:00.000Z' }; // before the pickup's end
    const a = anchorsOf(tapTooEarly, null);
    expect(a.outOfOrder).toBe(true);
    expect(a.delivery.arrive).toEqual({ ts: Z('2026-12-09T19:00:00Z'), src: 'board' });
    expect(a.delivery.depart).toEqual({ ts: a.delivery.arrive!.ts, src: 'button' });
    const t = momentTimes(a)!;
    expect([...t].sort((x, y) => x - y)).toEqual(t);
  });
  it('runForward leaves times in order alone', () => {
    const m = [{ ts: 1, src: 'board' as const }, null, { ts: 3, src: 'board' as const }];
    expect(runForward(m)).toEqual({ moments: m, moved: false });
  });
  it('times in order are not flagged', () => {
    expect(anchorsOf(L, null).outOfOrder).toBe(false);
  });
});

describe('momentTimes', () => {
  it('is null for a load with no moment (undated)', () => {
    expect(momentTimes(anchorsOf(load('A', 'asap', null), null))).toBeNull();
  });
  it('a missing moment takes the one before it (an empty phase)', () => {
    const a = anchorsOf(load('A', '12-08-2026 08:00', null), null);
    expect(momentTimes(a)).toEqual(Array(4).fill(Z('2026-12-08T13:00:00Z')));
  });
});

describe('the work model: the Trip Logger never moves a trip\'s times (owner, 2026-12-16)', () => {
  const L2 = load('A', '12-14-2026 04:00', '12-15-2026 17:10');
  const build = async (stops: ReturnType<typeof stop>[], now: number, extra: Partial<typeof L2> = {}) =>
    (await import('../../../src/work/model')).buildWork({ loads: [{ ...L2, ...extra }], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops, now });
  it('recorded stops at the shipper and receiver are not used: the times are the load\'s', async () => {
    const atShipper = stop('pickup', '2026-12-14T00:46:00Z', '2026-12-14T07:30:00Z', 'A');
    const atReceiver = stop('delivery', '2026-12-15T20:00:00Z', '2026-12-15T23:30:00Z', 'A');
    const m = await build([atShipper, atReceiver], Z('2026-12-16T12:00:00Z'));
    const t = m.trips[0]!;
    expect(t.pickup.arrive).toEqual({ ts: Z('2026-12-14T09:00:00Z'), src: 'board' });
    expect(t.pickup.depart).toEqual({ ts: Z('2026-12-14T09:00:00Z'), src: 'board' });
    expect(t.delivery.arrive).toEqual({ ts: Z('2026-12-15T22:10:00Z'), src: 'board' });
    expect(t.delivery.depart).toEqual({ ts: Z('2026-12-15T22:10:00Z'), src: 'board' });
    expect(t.startTs).toBe(Z('2026-12-14T09:00:00Z'));
  });
  it('parked at the shipper the evening before: still booked until the appointment', async () => {
    const parked = stop('pickup', '2026-12-14T00:46:00Z', '2026-12-14T01:30:00Z', 'A');
    const m = await build([parked], Z('2026-12-14T01:51:00Z'));
    expect(m.trips[0]!.status).toBe('booked');
  });
  it('Picked up and Delivered (bot or app) set the trip\'s times', async () => {
    const m = await build([], Z('2026-12-16T12:00:00Z'), { pickedUpAt: '2026-12-14T10:15:00.000Z', deliveredAt: '2026-12-15T23:00:00.000Z' });
    const t = m.trips[0]!;
    expect(t.pickup.depart).toEqual({ ts: Z('2026-12-14T10:15:00Z'), src: 'button' });
    expect(t.delivery.depart).toEqual({ ts: Z('2026-12-15T23:00:00Z'), src: 'button' });
    expect(t.endTs).toBe(Z('2026-12-15T23:00:00Z'));
  });
});
