// The four moments as the Trip Logger saw them at the loads' exact pins (src/work/atPin.ts). Everything is made up:
// places near made-up points, times in New Jersey (Eastern, UTC-5 in December).
import { describe, expect, it } from 'vitest';
import type { Load, Stop } from '../../../src/loads/api';
import { pinKey } from '../../../src/loads/pin';
import type { LngLat } from '../../../src/types';
import { anchorsOf } from '../../../src/work/anchors';
import { seenAtPins, visitsNear } from '../../../src/work/atPin';
import type { FactSample } from '../../../src/work/dayFacts';

const Z = (iso: string): number => Date.parse(iso);
const SHIPPER: LngLat = [-74.0, 40.7];
const RECEIVER: LngLat = [-75.0, 40.0];
const OTHER: LngLat = [-76.0, 41.0];
const north = (p: LngLat, m: number): LngLat => [p[0], p[1] + m / 111_195];

const stop = (when: string, at: LngLat, name: string, precision = 'house'): Stop => {
  const s: Stop = { when, address: `${name} 1 EXAMPLE ST TESTVILLE, NJ 07000`, zip: '07000', street: '1 EXAMPLE ST', city: 'Testville', state: 'NJ' };
  return { ...s, pin: { lng: at[0], lat: at[1], precision, source: 'openstreetmap', for: pinKey(s), at: '2026-12-01T00:00:00Z' } };
};
const load = (id: string, pickup: Stop, delivery: Stop): Load => ({
  id, loadNo: id, broker: null, pickup, delivery, miles: { deadhead: 0, loaded: 100, total: 100 }, rate: 500, weight: null, equipment: null, commodity: null,
});

/** One sample a minute: [from, to, where] pieces, in order (UTC times). */
function track(...pieces: [string, string, LngLat][]): FactSample[] {
  const out: FactSample[] = [];
  for (const [a, b, at] of pieces) for (let t = Z(a); t < Z(b); t += 60_000) out.push({ t0: t, t1: t + 60_000, dt: 60, mv: 0, m: 0, d: 0, lng: at[0], lat: at[1], v: 0 });
  return out;
}

// pickup 10:00 EST = 15:00Z, delivery 18:30 EST = 23:30Z
const L1 = load('L1', stop('12-10-2026 10:00', SHIPPER, 'TEST SHIPPER'), stop('12-10-2026 18:30', RECEIVER, 'TEST RECEIVER'));
const DAY_AFTER = Z('2026-12-12T12:00:00Z');

describe('visitsNear', () => {
  it('driving past is not a visit; a short step out is one visit', () => {
    const s = track(['2026-12-10T12:00Z', '2026-12-10T12:03Z', SHIPPER], ['2026-12-10T12:03Z', '2026-12-10T13:00Z', OTHER]);
    expect(visitsNear(s, SHIPPER, 200, 0, Infinity)).toEqual([]);
    const yard = track(['2026-12-10T12:00Z', '2026-12-10T12:30Z', SHIPPER], ['2026-12-10T12:30Z', '2026-12-10T12:40Z', north(SHIPPER, 500)],
      ['2026-12-10T12:40Z', '2026-12-10T13:00Z', SHIPPER], ['2026-12-10T13:00Z', '2026-12-10T14:00Z', OTHER]);
    expect(visitsNear(yard, SHIPPER, 200, 0, Infinity)).toEqual([{ startTs: Z('2026-12-10T12:00Z'), endTs: Z('2026-12-10T13:00Z'), open: false }]);
  });
});

describe('seenAtPins', () => {
  it('arrived and left at both stops', () => {
    const s = track(
      ['2026-12-10T12:00Z', '2026-12-10T13:30Z', OTHER],
      ['2026-12-10T13:30Z', '2026-12-10T16:00Z', north(SHIPPER, 120)], // arrived 8:30, left 11:00
      ['2026-12-10T16:00Z', '2026-12-10T23:00Z', OTHER],
      ['2026-12-10T23:00Z', '2026-12-11T00:30Z', north(RECEIVER, 250)], // the receiver's wider yard
      ['2026-12-11T00:30Z', '2026-12-11T03:00Z', OTHER],
    );
    const r = seenAtPins([L1], s, DAY_AFTER).get('L1')!;
    expect(r.moments).toEqual({ v: 1, pickupTs: Z('2026-12-10T13:30Z'), pickupEndTs: Z('2026-12-10T16:00Z'), deliveryTs: Z('2026-12-10T23:00Z'), deliveryEndTs: Z('2026-12-11T00:30Z') });
    expect(r.settled).toBe(true);
    // the times win over the appointment; "Picked up" from the bot still wins over what was seen
    const a = anchorsOf({ ...L1, pickedUpAt: '2026-12-10T16:20:00Z' }, null, { seen: r.moments });
    expect(a.pickup.arrive).toEqual({ ts: Z('2026-12-10T13:30Z'), src: 'gps' });
    expect(a.pickup.depart).toEqual({ ts: Z('2026-12-10T16:20Z'), src: 'button' });
    expect(a.delivery.depart?.src).toBe('gps');
    expect(anchorsOf(L1, { v: 1, deliveryTs: Z('2026-12-10T23:40Z') }, { seen: r.moments }).delivery.arrive).toEqual({ ts: Z('2026-12-10T23:40Z'), src: 'override' });
  });

  it('came hours early and left again: arrived early, not picked up until the real stay', () => {
    // appointment 22:00 EST = 03:00Z next day
    const late = load('L2', stop('12-10-2026 22:00', SHIPPER, 'TEST SHIPPER'), stop('12-11-2026 18:00', RECEIVER, 'TEST RECEIVER'));
    const s = track(
      ['2026-12-10T19:00Z', '2026-12-10T20:00Z', SHIPPER], // 2 pm: turned away
      ['2026-12-10T20:00Z', '2026-12-11T02:20Z', north(SHIPPER, 3000)], // the truck stop down the road
      ['2026-12-11T02:20Z', '2026-12-11T04:00Z', SHIPPER], // let in 9:20 pm, out 11 pm
      ['2026-12-11T04:00Z', '2026-12-11T06:00Z', OTHER],
    );
    const atTruckStop = seenAtPins([late], s.filter((x) => x.t1 <= Z('2026-12-11T01:00Z')), Z('2026-12-11T01:00Z')).get('L2')!;
    expect(atTruckStop.moments).toEqual({ v: 1, pickupTs: Z('2026-12-10T19:00Z') }); // arrived early, not loaded yet
    const after = seenAtPins([late], s, Z('2026-12-11T06:00Z')).get('L2')!;
    expect(after.moments).toEqual({ v: 1, pickupTs: Z('2026-12-10T19:00Z'), pickupEndTs: Z('2026-12-11T04:00Z') });
    expect(after.settled).toBe(false);
  });

  it('a truck stop next to the receiver is not the receiver; a ZIP or city pin is never used', () => {
    const s = track(['2026-12-10T23:00Z', '2026-12-11T01:00Z', north(RECEIVER, 600)], ['2026-12-11T01:00Z', '2026-12-11T02:00Z', OTHER]);
    expect(seenAtPins([L1], s, DAY_AFTER).get('L1')).toBeUndefined();
    const zipOnly = load('L3', stop('12-10-2026 10:00', SHIPPER, 'TEST SHIPPER', 'zip'), stop('12-10-2026 18:30', RECEIVER, 'TEST RECEIVER', 'city'));
    const at = track(['2026-12-10T14:00Z', '2026-12-10T16:00Z', SHIPPER], ['2026-12-10T16:00Z', '2026-12-10T17:00Z', OTHER]);
    expect(seenAtPins([zipOnly], at, DAY_AFTER).get('L3')).toBeUndefined();
  });

  it('still inside at the end of the recording: not left yet', () => {
    const s = track(['2026-12-10T14:00Z', '2026-12-10T15:30Z', SHIPPER]);
    expect(seenAtPins([L1], s, Z('2026-12-10T15:35Z')).get('L1')!.moments).toEqual({ v: 1, pickupTs: Z('2026-12-10T14:00Z') });
  });

  it('a drop-off and the next pickup at the same place in one stay: drop-off near the arrival, pickup near the departure', () => {
    const a = load('A', stop('12-09-2026 08:00', OTHER, 'TEST ORIGIN'), stop('12-10-2026 07:00', SHIPPER, 'TEST DC'));
    const b = load('B', stop('12-10-2026 10:00', north(SHIPPER, 50), 'TEST DC'), stop('12-10-2026 18:30', RECEIVER, 'TEST RECEIVER'));
    const s = track(
      ['2026-12-09T12:00Z', '2026-12-09T14:00Z', OTHER],
      ['2026-12-09T14:00Z', '2026-12-10T11:00Z', [-74.5, 40.3]],
      ['2026-12-10T11:00Z', '2026-12-10T16:00Z', SHIPPER], // 6:00 to 11:00 EST
      ['2026-12-10T16:00Z', '2026-12-10T23:00Z', OTHER],
      ['2026-12-10T23:00Z', '2026-12-11T00:00Z', RECEIVER],
      ['2026-12-11T00:00Z', '2026-12-11T01:00Z', OTHER],
    );
    const r = seenAtPins([a, b], s, DAY_AFTER);
    expect(r.get('A')!.moments).toMatchObject({ deliveryTs: Z('2026-12-10T11:00Z'), deliveryEndTs: Z('2026-12-10T13:00Z') });
    expect(r.get('B')!.moments).toEqual({ v: 1, pickupTs: Z('2026-12-10T13:00Z'), pickupEndTs: Z('2026-12-10T16:00Z'), deliveryTs: Z('2026-12-10T23:00Z'), deliveryEndTs: Z('2026-12-11T00:00Z') });
    expect(r.get('B')!.sharedStart).toBe(true);
  });

  it('a pickup at the place of the last drop-off, after leaving in between: two stays', () => {
    const a = load('A', stop('12-09-2026 08:00', OTHER, 'TEST ORIGIN'), stop('12-10-2026 07:00', SHIPPER, 'TEST DC'));
    const b = load('B', stop('12-10-2026 20:00', SHIPPER, 'TEST DC'), stop('12-11-2026 18:30', RECEIVER, 'TEST RECEIVER'));
    const s = track(
      ['2026-12-09T13:00Z', '2026-12-09T14:00Z', OTHER],
      ['2026-12-09T14:00Z', '2026-12-10T11:00Z', [-74.5, 40.3]],
      ['2026-12-10T11:00Z', '2026-12-10T13:00Z', SHIPPER], // dropped 6–8 am
      ['2026-12-10T13:00Z', '2026-12-11T00:30Z', north(SHIPPER, 4000)],
      ['2026-12-11T00:30Z', '2026-12-11T02:30Z', SHIPPER], // back 7:30 pm, out 9:30 pm
      ['2026-12-11T02:30Z', '2026-12-11T04:00Z', OTHER],
    );
    const r = seenAtPins([a, b], s, Z('2026-12-11T04:00Z'));
    expect(r.get('A')!.moments).toMatchObject({ deliveryTs: Z('2026-12-10T11:00Z'), deliveryEndTs: Z('2026-12-10T13:00Z') });
    expect(r.get('B')!.moments).toMatchObject({ pickupTs: Z('2026-12-11T00:30Z'), pickupEndTs: Z('2026-12-11T02:30Z') });
    expect(r.get('B')!.sharedStart).toBe(false);
  });
});

describe('in the work model', () => {
  const s = track(
    ['2026-12-10T12:00Z', '2026-12-10T13:30Z', OTHER],
    ['2026-12-10T13:30Z', '2026-12-10T16:00Z', SHIPPER],
    ['2026-12-10T16:00Z', '2026-12-11T00:00Z', OTHER],
    ['2026-12-11T00:00Z', '2026-12-11T01:00Z', RECEIVER], // 7 pm: half an hour late
    ['2026-12-11T01:00Z', '2026-12-11T03:00Z', OTHER],
  );
  const facts = (date: string, from: number, to: number) => ({ v: 1 as const, date, deviceId: 'P1', tz: 'America/New_York', rows: 1, madeAt: 0, stops: [], segments: [], holes: [], samples: s.filter((x) => x.t0 >= from && x.t0 < to) });
  const days = [facts('2026-12-10', 0, Z('2026-12-11T05:00Z')), facts('2026-12-11', Z('2026-12-11T05:00Z'), Infinity)];

  it('the trip runs on what was seen; it is kept once final, and used where there is no recording', async () => {
    const { buildWork } = await import('../../../src/work/model');
    const { createWorkService } = await import('../../../src/work/service');
    const { againstAppointment } = await import('../../../src/weeks-page/standsOn');
    const base = { loads: [L1], fillups: [], settlements: [], costs: null, estimates: {}, edits: {}, enrich: {}, now: DAY_AFTER };
    const m = buildWork({ ...base, facts: days });
    const t = m.trips[0]!;
    expect(t.pickup.arrive).toEqual({ ts: Z('2026-12-10T13:30Z'), src: 'gps' });
    expect(t.delivery.depart).toEqual({ ts: Z('2026-12-11T01:00Z'), src: 'gps' });
    expect(againstAppointment(t.pickup.arrive, Z('2026-12-10T15:00Z'))).toBe('1 h 30 min early');
    expect(againstAppointment(t.delivery.arrive, Z('2026-12-10T23:30Z'))).toBe('30 min late');

    let kept: Record<string, import('../../../src/work/types').TripEdit> = {};
    const subs = new Set<() => void>();
    const src = <T,>(v: T) => ({ get: () => v, subscribe: () => () => undefined });
    const svc = createWorkService({
      loads: src([L1]), fillups: src([]), costs: src((await import('../../../src/money/costs')).defaultCosts()), settlements: src([]),
      estimates: src(new Map()), facts: src(days), now: () => DAY_AFTER,
      seen: { get: () => kept, subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); }, set: (id, v) => { kept = { ...kept, [id]: v! }; for (const f of subs) f(); } },
    });
    svc.get();
    await Promise.resolve();
    expect(kept.L1).toEqual(m.seen!.get('L1')!.moments);
    svc.get();
    await Promise.resolve();
    expect(svc.builds()).toBe(2); // the write rebuilt it once, and nothing more was written

    // another device without the recording: the kept times
    const other = buildWork({ ...base, facts: [], seen: kept });
    expect(other.trips[0]!.pickup.arrive).toEqual({ ts: Z('2026-12-10T13:30Z'), src: 'gps' });
  });
});

describe('a big facility (made-up places): the doors are further from the pin than the gate', () => {
  it('a visit begins within the radius and lasts while the truck stays within the stay radius', () => {
    // through the gate at the pin, then four hours on a door 390 m away, then gone
    const s = track(['2026-12-10T12:00Z', '2026-12-10T12:05Z', SHIPPER], ['2026-12-10T12:05Z', '2026-12-10T16:00Z', north(SHIPPER, 390)], ['2026-12-10T16:00Z', '2026-12-10T17:00Z', OTHER]);
    expect(visitsNear(s, SHIPPER, 200, 0, Infinity)).toEqual([{ startTs: Z('2026-12-10T12:00Z'), endTs: Z('2026-12-10T16:00Z'), open: false }]);
    // parked 390 m away without ever coming to the pin (a truck stop next door) is not a visit
    const nextDoor = track(['2026-12-10T12:00Z', '2026-12-10T16:00Z', north(SHIPPER, 390)], ['2026-12-10T16:00Z', '2026-12-10T17:00Z', OTHER]);
    expect(visitsNear(nextDoor, SHIPPER, 200, 0, Infinity)).toEqual([]);
  });

  it('a drop-off, hours away, then the next pickup at the same place: two stays, each load its own', () => {
    // the pin is along the block (precision street), and the second time the truck never comes closer than 260 m
    const A = load('A', stop('12-10-2026 08:00', SHIPPER, 'TEST SHIPPER'), stop('12-10-2026 12:00', RECEIVER, 'TEST PLANT', 'street'));
    const B = load('B', stop('12-11-2026 02:00', RECEIVER, 'TEST PLANT', 'street'), stop('12-11-2026 12:00', OTHER, 'TEST RECEIVER'));
    const s = track(
      ['2026-12-10T13:00Z', '2026-12-10T14:00Z', SHIPPER],
      ['2026-12-10T17:00Z', '2026-12-10T18:10Z', RECEIVER],              // the drop-off (noon EST)
      ['2026-12-10T18:10Z', '2026-12-11T05:50Z', north(RECEIVER, 5000)], // away for the afternoon and the evening
      ['2026-12-11T05:50Z', '2026-12-11T07:40Z', north(RECEIVER, 260)],  // back for the pickup (2:00 EST = 07:00Z)
      ['2026-12-11T07:40Z', '2026-12-11T17:00Z', north(OTHER, 5000)],
      ['2026-12-11T17:00Z', '2026-12-11T18:00Z', OTHER],
      ['2026-12-11T18:00Z', '2026-12-12T00:00Z', north(OTHER, 5000)],
    );
    const seen = seenAtPins([A, B], s, Z('2026-12-13T12:00:00Z'));
    expect(seen.get('A')!.moments).toMatchObject({ deliveryTs: Z('2026-12-10T17:00Z'), deliveryEndTs: Z('2026-12-10T18:10Z') });
    expect(seen.get('B')!.moments).toMatchObject({ pickupTs: Z('2026-12-11T05:50Z'), pickupEndTs: Z('2026-12-11T07:40Z'), deliveryTs: Z('2026-12-11T17:00Z') });
    expect(seen.get('B')!.sharedStart).toBe(false);
  });
});
