// @vitest-environment jsdom
// The on-time estimate of the ETA tile: the estimated arrival against the delivery appointment. Everything is made up.
import { describe, expect, it } from 'vitest';
import type { Stop } from '../../../src/loads/api';
import { createCounters } from '../../../src/today/counters';
import { liveEarnings } from '../../../src/today/earnings';
import { dueAt, onTime, spanText } from '../../../src/today/onTime';

const H = 3_600_000, MIN = 60_000;
const stop = (when: string | null): Stop => ({ when, address: '1 Example St, Springfield, CO 80000', zip: '80000', street: '1 Example St', city: 'Springfield', state: 'CO' });

describe('the delivery appointment', () => {
  it('is the last time written on the stop, on the receiver\'s clock (Colorado: UTC−7 in December)', () => {
    expect(dueAt(stop('12-17-2026 11:00'))).toBe(Date.parse('2026-12-17T18:00:00Z'));
    expect(dueAt(stop('12/17/2026 08:00-14:00'))).toBe(Date.parse('2026-12-17T21:00:00Z'));
  });
  it('a date with no time, or nothing readable, is no appointment', () => {
    expect(dueAt(stop('12-17-2026 asap'))).toBeNull();
    expect(dueAt(stop('soon'))).toBeNull();
    expect(dueAt(null)).toBeNull();
  });
});

describe('time to spare', () => {
  const due = Date.parse('2026-12-17T18:00:00Z');
  it('plenty, tight (under an hour), late', () => {
    expect(onTime(due - 3 * H - 5 * MIN, due)).toEqual({ kind: 'ok', marginMs: 3 * H + 5 * MIN, text: '3 h 05 min to spare' });
    expect(onTime(due - 25 * MIN, due)).toMatchObject({ kind: 'tight', text: 'only 25 min to spare' });
    expect(onTime(due + 2 * H + 10 * MIN, due)).toMatchObject({ kind: 'late', text: 'late by 2 h 10 min' });
    expect(onTime(due, due)).toMatchObject({ kind: 'tight', text: 'only 0 min to spare' });
  });
  it('nothing to say without an arrival or an appointment', () => {
    expect(onTime(null, due)).toBeNull();
    expect(onTime(due, null)).toBeNull();
  });
  it('long spans read in days', () => {
    expect(spanText(26 * H)).toBe('1 d 2 h');
    expect(spanText(45 * MIN)).toBe('45 min');
  });
});

describe('the ETA tile', () => {
  const pickupAt = Date.parse('2026-12-16T00:00:00Z');
  // 10 h after pickup, 500 of 1,800 mi done at 50 mph: 26 h of driving left
  const e = liveEarnings({ rate: 4000, cutPercent: 12, fuelUsd: 900, fuelGal: 250, pickupAt, deliveryAt: null, now: pickupAt + 10 * H, routeM: 1800 * 1609.344, alongM: 500 * 1609.344, loadMiles: 1800 })!;
  const dueLine = (due: number | null): HTMLElement => {
    const c = createCounters();
    c.set(e, { kind: 'usd' }, null, due);
    return c.el.querySelector('.td-ct-due')!;
  };
  it('says how late the load is running, and when it is due', () => {
    expect(e.etaAt).toBeCloseTo(pickupAt + 36 * H, -3);
    const line = dueLine(pickupAt + 34 * H);
    expect(line.textContent).toMatch(/^Running late by 2 h 00 min · due /);
    expect(line.className).toBe('td-ct-due td-ct-due-late');
  });
  it('says how much there is to spare; nothing without an appointment', () => {
    expect(dueLine(pickupAt + 40 * H).textContent).toBe('4 h 00 min to spare');
    expect(dueLine(null).textContent).toBe('');
  });
  it('by the clock alone (no speed yet) the appointment is not compared with itself', () => {
    const clock = liveEarnings({ rate: 4000, cutPercent: 12, fuelUsd: null, fuelGal: null, pickupAt, deliveryAt: pickupAt + 30 * H, now: pickupAt + 5 * MIN, routeM: null, alongM: null, loadMiles: null })!;
    const c = createCounters();
    c.set(clock, { kind: 'usd' }, null, pickupAt + 30 * H);
    expect(c.el.querySelector('.td-ct-due')!.textContent).toBe('');
  });
});
