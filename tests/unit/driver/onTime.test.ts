// On time, late, and why: made-up loads.
import { describe, expect, it } from 'vitest';
import { judgeLoad, timingOf, type Parts } from '../../../src/driver/onTime';
import { targetOf } from '../../../src/driver/loadBand';
import { onTimeFacts } from '../../../src/driver/facts/onTime';
import { H, loadStop, MIN } from './kit';
import { APPT, habits, lateCase, RATE } from './made';

const judge = (o: Parameters<typeof lateCase>[0] = {}) => judgeLoad(lateCase(o), habits(), RATE)!;
const total = (p: Parts) => (p.shipperLateS ?? 0) + (p.shipperHeldS ?? 0) + p.roadS + p.stopsS - p.spareS;

describe('the delivery window', () => {
  it('reads a range, a single time and a date only', () => {
    const range = targetOf(loadStop('03/02/2026 08:00 - 14:00'))!, one = targetOf(loadStop('03/02/2026 08:00'))!, date = targetOf(loadStop('03/02/2026'))!;
    const at = (h: number) => Date.parse('2026-03-02T00:00:00Z') + h * H; // Missouri is UTC−6 then
    expect([13.9, 15, 21].map((h) => timingOf(range, at(h)).outcome)).toEqual(['early', 'onTime', 'late']);
    expect(timingOf(one, at(14) + 15 * MIN).outcome).toBe('onTime');
    expect(timingOf(one, at(14) + 16 * MIN).outcome).toBe('late');
    expect(timingOf(date, at(20)).outcome).toBe('onTime');
    expect(timingOf(range, at(21))).toMatchObject({ afterTargetS: 7 * 3600, afterDeadlineS: 3600 });
  });
});

describe('why', () => {
  it('adds up to arrival less target, to the second', () => {
    for (const o of [{}, { shipperArrive: APPT + 2 * H, leftAfterH: 3.5 }, { movingH: 12.4, stoppedH: 0.2 }, { apptTs: null }, { delivery: '03/02/2026' }]) {
      const r = judge(o);
      expect(total(r.parts!)).toBeCloseTo(r.delivery.afterTargetS, 6);
    }
  });
  it('names each cause on a load built for it', () => {
    expect(judge({ shipperArrive: APPT + 3 * H, leftAfterH: 4 }).verdict).toBe('shipperLate');
    const held = judge({ leftAfterH: 4 });
    expect(held).toMatchObject({ verdict: 'shipperHeld', pickupOnTime: false });
    expect(held.text).toContain('The shipper held you 3 h (left 4 h after the appointment; usually 1 h).');
    expect(judge({ movingH: 14 }).verdict).toBe('road');
    expect(judge({ stoppedH: 5 }).verdict).toBe('stops');
    // the window opens 8 h after the appointment: the 12 h needed never fit
    const short = judge({ delivery: '03/02/2026 16:00' });
    expect(short.verdict).toBe('notEnoughTime');
    expect(short.parts!.spareS).toBe(-4 * 3600);
  });
  it('names rain, and says what was made up', () => {
    const c = lateCase({ leftAfterH: 4, movingH: 9 });
    c.trip.weather = { tempMinC: 0, tempMaxC: 1, tempMeanC: 1, headMps: 0, wetS: 7200, snowS: 0 };
    const r = judgeLoad(c, habits(), RATE)!;
    expect(r.roadName).toBe('rain');
    expect(r.text).toContain('You made up 1 h.');
  });
  it('leaves the shipper parts unknown, not guessed', () => {
    const r = judge({ apptTs: null, leftAfterH: 4 });
    expect(r.parts).toMatchObject({ shipperLateS: null, shipperHeldS: null });
    expect(r.pickupOnTime).toBeNull();
    expect(r.text).toContain('unknown');
  });
  it('has no why until speeds are learned, and nothing without a delivery time', () => {
    const h = habits();
    h.speed.moving.value = null;
    expect(judgeLoad(lateCase({ leftAfterH: 6 }), h, RATE)!.text).toContain('Why: not learned yet.');
    expect(judgeLoad({ ...lateCase(), target: null }, habits(), RATE)).toBeNull();
  });
  it('splits the on-time rate by how the pickup went', () => {
    const cases = [0, 1, 2, 3, 4, 5].map((i) => ({ ...lateCase(i < 3 ? {} : { leftAfterH: 4 }) }));
    cases.forEach((c, i) => { c.trip = { ...c.trip, id: `c${i}` }; });
    const results = new Map(cases.map((c) => [c.trip.id, judgeLoad(c, habits(), RATE)!]));
    const facts = onTimeFacts(cases, results).facts;
    expect(facts.find((f) => f.id === 'pickupOk')).toMatchObject({ value: 1, count: 3 });
    expect(facts.find((f) => f.id === 'pickupHeld')).toMatchObject({ value: 0, count: 3 });
    expect(facts.find((f) => f.id === 'lateCauses')!.series![0]!.label).toBe('The shipper held you');
  });
});
