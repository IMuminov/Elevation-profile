import { describe, expect, it } from 'vitest';
import { anchorsOf, momentTimes, runForward } from '../../../src/work/anchors';
import { load, stop, Z } from './helpers';

// Eastern standard time in December: 08:00 local = 13:00Z.
const L = load('A', '12-08-2026 08:00-10:00', '12-09-2026 14:00-16:00');
const PICK = stop('pickup', '2026-12-08T12:40:00Z', '2026-12-08T14:30:00Z', 'A');
const DEL = stop('delivery', '2026-12-09T18:50:00Z', '2026-12-09T21:20:00Z', 'A');
const EDIT = { v: 1 as const, pickupTs: Z('2026-12-08T12:00:00Z'), pickupEndTs: Z('2026-12-08T15:00:00Z'), deliveryTs: Z('2026-12-09T19:00:00Z'), deliveryEndTs: Z('2026-12-09T22:00:00Z') };
const TAPS = { pickedUpAt: '2026-12-08T14:45:00.000Z', deliveredAt: '2026-12-09T21:00:00.000Z' };

describe('Arrived at the shipper (the trip starts)', () => {
  it('1st: a time corrected by hand', () => {
    expect(anchorsOf(L, [PICK], EDIT).pickup.arrive).toEqual({ ts: EDIT.pickupTs, src: 'override' });
  });
  it('2nd: the GPS pickup stop of this load, its start', () => {
    expect(anchorsOf(L, [PICK], null).pickup.arrive).toEqual({ ts: PICK.startTs, src: 'gps' });
  });
  it('a pickup stop of another load, or a stop of another kind, is not used', () => {
    const other = stop('pickup', '2026-12-08T11:00:00Z', '2026-12-08T11:30:00Z', 'B');
    const fuel = stop('fuel', '2026-12-08T11:00:00Z', '2026-12-08T11:30:00Z', 'A');
    expect(anchorsOf(L, [other, fuel], null).pickup.arrive).toEqual({ ts: Z('2026-12-08T13:00:00Z'), src: 'board' });
  });
  it('3rd: the pickup appointment\'s start', () => {
    expect(anchorsOf(L, [], null).pickup.arrive).toEqual({ ts: Z('2026-12-08T13:00:00Z'), src: 'board' });
  });
  it('4th: the "left the shipper" moment', () => {
    const noPickupDate = load('A', null, '12-09-2026 14:00');
    const a = anchorsOf({ ...noPickupDate, ...TAPS }, [], null);
    expect(a.pickup.arrive).toEqual({ ts: Z(TAPS.pickedUpAt), src: 'button' });
    expect(a.pickup.depart).toEqual(a.pickup.arrive);
  });
});

describe('Left the shipper', () => {
  it('1st: corrected by hand, above a tap', () => {
    expect(anchorsOf({ ...L, ...TAPS }, [PICK], EDIT).pickup.depart).toEqual({ ts: EDIT.pickupEndTs, src: 'override' });
  });
  it('2nd: Picked up tapped in the bot, above the logger', () => {
    expect(anchorsOf({ ...L, ...TAPS }, [PICK], null).pickup.depart).toEqual({ ts: Z(TAPS.pickedUpAt), src: 'button' });
  });
  it('3rd: the GPS pickup stop\'s end', () => {
    expect(anchorsOf(L, [PICK], null).pickup.depart).toEqual({ ts: PICK.endTs, src: 'gps' });
  });
  it('4th: the pickup appointment\'s end', () => {
    expect(anchorsOf(L, [], null).pickup.depart).toEqual({ ts: Z('2026-12-08T15:00:00Z'), src: 'board' });
  });
  it('4th: the appointment\'s start when it has no end (one time, or a date alone)', () => {
    expect(anchorsOf(load('A', '12-08-2026 08:00', null), [], null).pickup.depart).toEqual({ ts: Z('2026-12-08T13:00:00Z'), src: 'board' });
    expect(anchorsOf(load('A', '12-08-2026', null), [], null).pickup.depart).toEqual({ ts: Z('2026-12-08T05:00:00Z'), src: 'board' });
  });
  it('an unreadable tap is skipped', () => {
    expect(anchorsOf({ ...L, pickedUpAt: 'not a time' }, [], null).pickup.depart?.src).toBe('board');
  });
});

describe('Arrived at the receiver', () => {
  it('1st: corrected by hand', () => {
    expect(anchorsOf(L, [DEL], EDIT).delivery.arrive).toEqual({ ts: EDIT.deliveryTs, src: 'override' });
  });
  it('2nd: the GPS delivery stop, its start', () => {
    expect(anchorsOf(L, [DEL], null).delivery.arrive).toEqual({ ts: DEL.startTs, src: 'gps' });
  });
  it('3rd: the delivery appointment\'s start', () => {
    expect(anchorsOf(L, [], null).delivery.arrive).toEqual({ ts: Z('2026-12-09T19:00:00Z'), src: 'board' });
  });
  it('4th: the "left the receiver" moment', () => {
    const a = anchorsOf({ ...load('A', '12-08-2026 08:00', null), ...TAPS }, [], null);
    expect(a.delivery.arrive).toEqual({ ts: Z(TAPS.deliveredAt), src: 'button' });
  });
});

describe('Left the receiver (the trip ends)', () => {
  it('1st: corrected by hand, above a tap', () => {
    expect(anchorsOf({ ...L, ...TAPS }, [DEL], EDIT).delivery.depart).toEqual({ ts: EDIT.deliveryEndTs, src: 'override' });
  });
  it('2nd: Delivered tapped in the bot, above the logger', () => {
    expect(anchorsOf({ ...L, ...TAPS }, [DEL], null).delivery.depart).toEqual({ ts: Z(TAPS.deliveredAt), src: 'button' });
  });
  it('3rd: the GPS delivery stop\'s end', () => {
    expect(anchorsOf(L, [DEL], null).delivery.depart).toEqual({ ts: DEL.endTs, src: 'gps' });
  });
  it('4th: the delivery appointment\'s end, else its start', () => {
    expect(anchorsOf(L, [], null).delivery.depart).toEqual({ ts: Z('2026-12-09T21:00:00Z'), src: 'board' });
    expect(anchorsOf(load('A', null, '12-09-2026 14:00'), [], null).delivery.depart).toEqual({ ts: Z('2026-12-09T19:00:00Z'), src: 'board' });
  });
  it('4th: a statement\'s date at noon (Eastern) when the load has no dates', () => {
    const a = anchorsOf(load('A', 'asap', null), [], null, { statementDate: '2026-12-08' });
    expect(a.delivery.depart).toEqual({ ts: Z('2026-12-08T17:00:00Z'), src: 'statement' });
    expect(momentTimes(a)).toEqual(Array(4).fill(Z('2026-12-08T17:00:00Z')));
  });
  it('the statement is not used when the load has a date of its own', () => {
    expect(anchorsOf(load('A', '12-08-2026 08:00', null), [], null, { statementDate: '2026-12-01' }).delivery.depart).toBeNull();
  });
});

describe('several pickups or deliveries', () => {
  it('is one trip from the first shipper to the last receiver', () => {
    const p2 = stop('pickup', '2026-12-08T16:00:00Z', '2026-12-08T17:00:00Z', 'A');
    const d1 = stop('delivery', '2026-12-09T15:00:00Z', '2026-12-09T16:00:00Z', 'A');
    const a = anchorsOf(L, [p2, DEL, PICK, d1], null);
    expect(a.pickup.arrive?.ts).toBe(PICK.startTs);
    expect(a.pickup.depart?.ts).toBe(PICK.endTs);
    expect(a.delivery.arrive?.ts).toBe(DEL.startTs);
    expect(a.delivery.depart?.ts).toBe(DEL.endTs);
  });
});

describe('times out of order', () => {
  it('a moment earlier than the one before it is set to it and the trip is flagged', () => {
    const tapTooEarly = { ...L, deliveredAt: '2026-12-08T14:00:00.000Z' }; // before the pickup's end
    const a = anchorsOf(tapTooEarly, [], null);
    expect(a.outOfOrder).toBe(true);
    expect(a.delivery.arrive).toEqual({ ts: Z('2026-12-09T19:00:00Z'), src: 'board' });
    expect(a.delivery.depart).toEqual({ ts: a.delivery.arrive!.ts, src: 'button' });
    const t = momentTimes(a)!;
    expect([...t].sort((x, y) => x - y)).toEqual(t);
  });
  it('runForward leaves times in order alone', () => {
    const m = [{ ts: 1, src: 'gps' as const }, null, { ts: 3, src: 'board' as const }];
    expect(runForward(m)).toEqual({ moments: m, moved: false });
  });
  it('times in order are not flagged', () => {
    expect(anchorsOf(L, [PICK, DEL], null).outOfOrder).toBe(false);
  });
});

describe('momentTimes', () => {
  it('is null for a load with no moment (undated)', () => {
    expect(momentTimes(anchorsOf(load('A', 'asap', null), [], null))).toBeNull();
  });
  it('a missing moment takes the one before it (an empty phase)', () => {
    const a = anchorsOf(load('A', '12-08-2026 08:00', null), [], null);
    expect(momentTimes(a)).toEqual(Array(4).fill(Z('2026-12-08T13:00:00Z')));
  });
});

describe('Parked at the shipper before the appointment (owner, 2026-12-14)', () => {
  // Pickup Monday 04:00 Eastern = 09:00Z; the truck stopped at the shipper Sunday 19:46 Eastern (00:46Z Monday)
  const P = load('A', '12-14-2026 04:00', '12-15-2026 17:10');
  const PARKED = stop('pickup', '2026-12-14T00:46:00Z', '2026-12-14T01:30:00Z', 'A');
  it('a stop that runs to the end of the recording is an arrival, not a departure: the truck is still there', () => {
    const a = anchorsOf(P, [PARKED], null, { recordedUntil: PARKED.endTs });
    expect(a.pickup.arrive).toEqual({ ts: PARKED.startTs, src: 'gps' });
    expect(a.pickup.depart).toEqual({ ts: Z('2026-12-14T09:00:00Z'), src: 'board' });
  });
  it('drop and hook: a shipper stop left hours before the appointment is a drop visit, not the trip', () => {
    const a = anchorsOf(P, [PARKED], null, { recordedUntil: Z('2026-12-14T02:30:00Z') });
    expect(a.drop).toEqual({ startTs: PARKED.startTs, endTs: PARKED.endTs });
    expect(a.pickup.arrive).toEqual({ ts: Z('2026-12-14T09:00:00Z'), src: 'board' });
    expect(a.pickup.depart?.src).toBe('board');
  });
  it('waiting at the shipper overnight is no drop visit', () => {
    expect(anchorsOf(P, [PARKED], null, { recordedUntil: PARKED.endTs }).drop).toBeNull();
  });
  it('a stop left near the appointment is the departure', () => {
    const atDock = stop('pickup', '2026-12-14T00:46:00Z', '2026-12-14T09:10:00Z', 'A');
    expect(anchorsOf(P, [atDock], null, { recordedUntil: Z('2026-12-14T12:00:00Z') }).pickup.depart).toEqual({ ts: atDock.endTs, src: 'gps' });
  });
  it('the receiver: a stop still going on gives no "left the receiver"', () => {
    const atRcv = stop('delivery', '2026-12-15T22:00:00Z', '2026-12-15T23:30:00Z', 'A');
    expect(anchorsOf(P, [atRcv], null, { recordedUntil: atRcv.endTs }).delivery.depart?.src).toBe('board');
  });
});

describe('the work model: at the shipper the evening before', () => {
  it('the trip is "At shipper", not "Loaded", until the truck leaves near the appointment', async () => {
    const { buildWork } = await import('../../../src/work/model');
    const L2 = load('A', '12-14-2026 04:00', '12-15-2026 17:10');
    const parked = stop('pickup', '2026-12-14T00:46:00Z', '2026-12-14T01:30:00Z', 'A');
    const now = Z('2026-12-14T01:51:00Z');
    const m = buildWork({ loads: [L2], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops: [parked], recordedUntil: parked.endTs, now });
    expect(m.current?.status).toBe('at-pickup');
    expect(m.current?.phases.find((p) => p.kind === 'loaded')?.startTs).toBe(Z('2026-12-14T09:00:00Z'));
  });
});

describe('the work model: drop and hook (owner, 2026-12-14)', () => {
  const L3 = load('A', '12-14-2026 04:00', '12-15-2026 17:10');
  // Sun 19:46 ET at the shipper 25 min (empty trailer dropped), then a truck stop; back at 03:50 ET, gone loaded 04:35 ET
  const dropped = stop('pickup', '2026-12-14T00:46:00Z', '2026-12-14T01:11:00Z', 'A');
  const build = async (stops: ReturnType<typeof stop>[], recordedUntil: number, now: number) =>
    (await import('../../../src/work/model')).buildWork({ loads: [L3], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, facts: [], enrich: {}, stops, recordedUntil, now });
  it('resting at the truck stop: no trip under way, the load is next with the drop on it', async () => {
    const now = Z('2026-12-14T03:00:00Z');
    const m = await build([dropped, stop('rest', '2026-12-14T01:30:00Z', '2026-12-14T02:55:00Z')], Z('2026-12-14T02:55:00Z'), now);
    expect(m.current).toBeNull();
    const t = m.trips[0]!;
    expect(t.status).toBe('booked');
    expect(t.drop).toEqual({ startTs: dropped.startTs, endTs: dropped.endTs });
    const { liveCardModel } = await import('../../../src/today/liveCard');
    expect(liveCardModel(m, now, null)?.sub).toContain('Trailer dropped at the shipper Sun 7:46 PM');
    expect(t.notes.map((n) => n.text).join(' ')).toContain('Trailer dropped at the shipper');
  });
  it('back for the loaded trailer: the trip runs from the return', async () => {
    const hook = stop('pickup', '2026-12-14T08:50:00Z', '2026-12-14T09:35:00Z', 'A');
    const m = await build([{ ...dropped, kind: 'unknown' as const, loadId: undefined }, hook], Z('2026-12-14T11:00:00Z'), Z('2026-12-14T11:00:00Z'));
    const t = m.trips[0]!;
    expect(t.status).toBe('loaded');
    expect(t.startTs).toBe(hook.startTs);
    expect(t.pickup.depart).toEqual({ ts: hook.endTs, src: 'gps' });
  });
});
