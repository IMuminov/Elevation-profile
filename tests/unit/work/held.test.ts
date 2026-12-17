// A load past its delivery appointment stays on the road until something says it ended. Made-up times.
import { describe, expect, it } from 'vitest';
import { heldOpen, holdLate } from '../../../src/work/held';
import { statusOf } from '../../../src/work/phases';
import type { Anchors, Src } from '../../../src/work/types';

const H = 3_600_000;
const T0 = Date.parse('2026-12-14T12:00:00Z');
const at = (h: number, src: Src = 'board') => ({ ts: T0 + h * H, src });
const trip = (deliverySrc: Src = 'board', arriveSrc: Src = deliverySrc): Anchors => ({
  pickup: { arrive: at(0), depart: at(1, 'button') }, delivery: { arrive: at(20, arriveSrc), depart: at(21, deliverySrc) }, outOfOrder: false, overlap: false,
});
const C = { maxH: 72, aheadMs: 60_000 };

describe('heldOpen', () => {
  it('past the appointment with no Delivered time: still loaded, not closed', () => {
    const now = T0 + 26 * H;
    expect(statusOf(trip(), now)).toBe('closed');
    const a = heldOpen(trip(), now, null, C);
    expect(a.held).toBe(true);
    expect(statusOf(a, now)).toBe('loaded');
    expect(a.delivery.depart!.ts).toBe(now + 60_000);
  });
  it('seen arriving at the receiver by the Trip Logger: at the delivery until it leaves or Delivered is tapped', () => {
    const now = T0 + 26 * H;
    const a = heldOpen(trip('board', 'gps'), now, null, C);
    expect(a.delivery.arrive).toEqual(at(20, 'gps'));
    expect(statusOf(a, now)).toBe('at-delivery');
  });
  it('a Delivered time, a typed time or the Trip Logger seeing it leave closes it as before', () => {
    const now = T0 + 26 * H;
    for (const src of ['button', 'override', 'gps'] as const) {
      const a = heldOpen(trip(src), now, null, C);
      expect(a.held).toBeUndefined();
      expect(statusOf(a, now)).toBe('closed');
    }
  });
  it('before the appointment nothing changes; nor once the next load has begun, nor 72 h after it', () => {
    expect(heldOpen(trip(), T0 + 10 * H, null, C).held).toBeUndefined();
    expect(heldOpen(trip(), T0 + 26 * H, T0 + 25 * H, C).held).toBeUndefined();
    expect(heldOpen(trip(), T0 + 26 * H, T0 + 30 * H, C).held).toBe(true);
    expect(heldOpen(trip(), T0 + (21 + 73) * H, null, C).held).toBeUndefined();
  });
});

describe('holdLate', () => {
  it('holds the late load only while the load after it has not started', () => {
    const later: Anchors = { pickup: { arrive: at(30), depart: at(31) }, delivery: { arrive: at(40), depart: at(41) }, outOfOrder: false, overlap: false };
    const m = new Map([['a', trip()], ['b', later]]);
    expect(holdLate(m, T0 + 26 * H).get('a')!.held).toBe(true);
    expect(holdLate(m, T0 + 32 * H).get('a')!.held).toBeUndefined();
    expect(holdLate(m, T0 + 26 * H).get('b')!.held).toBeUndefined();
  });
});
