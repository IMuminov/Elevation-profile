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
  it('early is plus (green), late is minus (red)', () => {
    expect(onTime(due - 3 * H - 5 * MIN, due)).toEqual({ kind: 'early', marginMs: 3 * H + 5 * MIN, text: '+3 h 05 min' });
    expect(onTime(due - 25 * MIN, due)).toMatchObject({ kind: 'early', text: '+25 min' });
    expect(onTime(due + 1 * H + 45 * MIN, due)).toMatchObject({ kind: 'late', text: '−1 h 45 min' });
    expect(onTime(due, due)).toMatchObject({ kind: 'early', text: '+0 min' });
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
    return c.eta.querySelector('.td-ct-due')!;
  };
  it('late: minus, in red', () => {
    expect(e.etaAt).toBeCloseTo(pickupAt + 36 * H, -3);
    const line = dueLine(pickupAt + 34 * H);
    expect(line.textContent).toBe('−2 h 00 min');
    expect(line.className).toBe('td-ct-due td-ct-due-late');
  });
  it('early: plus, in green; nothing without an appointment', () => {
    const line = dueLine(pickupAt + 40 * H);
    expect(line.textContent).toBe('+4 h 00 min');
    expect(line.className).toBe('td-ct-due td-ct-due-early');
    expect(dueLine(null).textContent).toBe('');
  });
  it('the figures are numbers only; the arrival on the 24-hour clock, against the appointment', () => {
    const c = createCounters('Denver');
    c.set(e, { kind: 'usd' }, null, pickupAt + 40 * H);
    const v = [...c.el.querySelectorAll('.td-ct-v')].map((x) => x.textContent);
    expect(v[0]).toMatch(/^\$[\d,]+$/);
    expect(v[1]).toBe('7.2');
    expect(v[2]).toBe('50.0');
    expect(c.el.textContent).not.toMatch(/AM|PM|mph|gross/);
    expect(c.etaLabel.textContent).toBe('Arriving in Denver');
    expect(c.eta.querySelector('.td-eta-time')!.textContent).toMatch(/^(?:[A-Z][a-z]{2} )?\d{2}:\d{2}$/);
    expect(c.eta.querySelector('.td-eta-note')!.textContent).toMatch(/^before the (?:[A-Z][a-z]{2} )?\d{2}:\d{2} E[SD]T appointment$/);
  });
  it('by the clock alone (tracking off) the arrival is the appointment: no difference shown', () => {
    const clock = liveEarnings({ rate: 4000, cutPercent: 12, fuelUsd: null, fuelGal: null, pickupAt, deliveryAt: pickupAt + 30 * H, now: pickupAt + 10 * H, routeM: null, alongM: null, loadMiles: 1500 })!;
    expect(clock.avgMph).not.toBeNull();
    const c = createCounters();
    c.set(clock, { kind: 'usd' }, null, pickupAt + 30 * H);
    expect(c.eta.querySelector('.td-ct-due')!.textContent).toBe('');
  });
  it('by the clock alone (no speed yet) the appointment is not compared with itself', () => {
    const clock = liveEarnings({ rate: 4000, cutPercent: 12, fuelUsd: null, fuelGal: null, pickupAt, deliveryAt: pickupAt + 30 * H, now: pickupAt + 5 * MIN, routeM: null, alongM: null, loadMiles: null })!;
    const c = createCounters();
    c.set(clock, { kind: 'usd' }, null, pickupAt + 30 * H);
    expect(c.eta.querySelector('.td-ct-due')!.textContent).toBe('');
  });
});

describe('past the appointment with tracking off', () => {
  it('no arrival time is made up: a dash, late by the time since the appointment', () => {
    const pickupAt = Date.parse('2026-12-16T00:00:00Z');
    const due = pickupAt + 30 * H;
    const e = liveEarnings({ rate: 4000, cutPercent: 12, fuelUsd: null, fuelGal: null, pickupAt, deliveryAt: due, now: due + 2 * H, routeM: null, alongM: null, loadMiles: 1500 })!;
    const c = createCounters('Denver');
    c.set(e, { kind: 'usd' }, null, due);
    expect(c.eta.querySelector('.td-eta-time')!.textContent).toBe('—');
    expect(c.eta.querySelector('.td-ct-due')!.textContent).toBe('−2 h 00 min');
    expect(c.eta.querySelector('.td-eta-note')!.textContent).toMatch(/^past the .* appointment$/);
  });
});
