// Fuel in the tanks: counts down from the newest full fill-up by the GPS miles at the last tank's MPG. All made up.
import { describe, expect, it } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { arrivalAt, tankLevel, tankText } from '../../../src/fuel/tankLevel';
import type { FactSample } from '../../../src/work/dayFacts';

const TANK = { fullGal: 230, belowEGal: 55, maxFillGal: 300, readings: 0 };
const MI = 1609.344, H = 3_600_000;
const fill = (id: string, when: string, gallons: number, odometer: number | null, extra: Partial<Fillup> = {}): Fillup => ({
  id, gallons, pricePerGal: 4, totalUsd: gallons * 4, retailPerGal: null, receiptNo: null, odometer, engineMinutes: null,
  tz: 'UTC', when, whenIsNow: false, location: { lat: null, lng: null, label: null }, addedAt: `${when}:00Z`, ...extra,
});
/** One sample per hour from `from`, `miPerH` miles each. */
const drive = (from: number, hours: number, miPerH: number): FactSample[] => Array.from({ length: hours }, (_, i) => ({
  t0: from + i * H, t1: from + (i + 1) * H, dt: 3600, mv: 3600, m: miPerH * MI, d: miPerH * MI, lng: -90, lat: 40, v: 25,
}));
// two full fills: the second took 140 gal after 1,050 trip miles (dash miles to ground miles: a tiny factor, so read the mpg back)
const fills = [fill('a', '2026-11-01T08:00', 150, null), fill('b', '2026-11-03T08:00', 140, 1050)];
const fullAt = Date.parse('2026-11-03T08:00:00Z');

describe('fuel in the tanks', () => {
  it('full at the fill-up; 7 h of driving at 60 mph burn 420 mi ÷ the last tank\'s mpg', () => {
    const t = tankLevel(fills, drive(fullAt, 7, 60), fullAt + 8 * H)!;
    expect(t.mpgSource).toBe('last');
    expect(t.mpg).toBeGreaterThan(7);
    expect(t.milesSince).toBeCloseTo(420, 6);
    expect(t.burnedGal).toBeCloseTo(420 / t.mpg, 6);
    expect(t.leftGal).toBeCloseTo(TANK.fullGal - 420 / t.mpg, 6);
    expect(t.rangeMi).toBeCloseTo(t.leftGal! * t.mpg, 6);
    expect(t.toEMi).toBeCloseTo((t.leftGal! - TANK.belowEGal) * t.mpg, 6);
    expect(t.recordedTo).toBe(fullAt + 7 * H);
  });
  it('driving before the fill-up does not count; a sample cut by it counts in part', () => {
    const t = tankLevel(fills, drive(fullAt - 2.5 * H, 4, 60), fullAt + 2 * H)!;
    expect(t.milesSince).toBeCloseTo(90, 6); // half of the third hour + the fourth
  });
  it('a partial fill-up since adds its gallons; never more than full, never below empty', () => {
    const part = fill('p', '2026-11-03T14:00', 30, null, { partial: true });
    const t = tankLevel([...fills, part], drive(fullAt, 7, 60), fullAt + 8 * H)!;
    expect(t.partialGal).toBe(30);
    expect(t.leftGal).toBeCloseTo(TANK.fullGal - 420 / t.mpg + 30, 6);
    expect(tankLevel([...fills, part], drive(fullAt, 2, 60), fullAt + 8 * H)!.leftGal).toBeCloseTo(TANK.fullGal, 9); // 120 mi burn under 30 gal
    expect(tankLevel(fills, drive(fullAt, 60, 60), fullAt + 61 * H)!.leftGal).toBe(0);
  });
  it('no recording since the fill-up: not known (just filled: still full)', () => {
    const old = tankLevel(fills, drive(fullAt - 10 * H, 5, 60), fullAt + 5 * H)!;
    expect(old.milesSince).toBeNull();
    expect(old.leftGal).toBeNull();
    expect(tankLevel(fills, null, fullAt + 20 * 60_000)!.leftGal).toBeCloseTo(TANK.fullGal, 9);
  });
  it('the last tank out of the ordinary: the newest tanks together; nothing measured: the assumed mpg', () => {
    const odd = [...fills, fill('c', '2026-11-05T08:00', 40, 1050)]; // 26 mpg: an unlogged fill-up
    expect(tankLevel(odd, null, Date.parse('2026-11-05T08:10:00Z'))!.mpgSource).toBe('recent');
    expect(tankLevel([fill('a', '2026-11-01T08:00', 150, null)], null, Date.parse('2026-11-01T08:10:00Z'))!.mpgSource).toBe('assumed');
  });
  it('counts down from the learned tank; another truck is not known before its first full fill-up', () => {
    const learned = [fills[0]!, { ...fills[1]!, gallons: 198, gaugePct: 10 }]; // 220 gal from F to E
    const t = tankLevel(learned, null, fullAt + 60_000)!;
    expect(t.tank.readings).toBe(1);
    expect(t.leftGal).toBeGreaterThan(270);
    expect(t.toEMi).toBeCloseTo((t.leftGal! - t.tank.belowEGal) * t.mpg, 6);
    expect(tankLevel(learned, null, fullAt + 2 * H, [fullAt + H])).toBeNull();
  });
  it('nothing before the first full fill-up', () => {
    expect(tankLevel([], null, 0)).toBeNull();
    expect(tankLevel([fill('p', '2026-11-01T08:00', 30, null, { partial: true })], null, 0)).toBeNull();
  });
});

describe('the Fuel now row', () => {
  const base = { tank: TANK, fullAt: 0, partialGal: 0, mpg: 7.2, mpgSource: 'last' as const };
  it('gallons over miles, and what they stand on', () => {
    const t = { ...base, milesSince: 520, recordedTo: 10 * H, burnedGal: 72.2, leftGal: 157.8, rangeMi: 1136.2, toEMi: 812.2 };
    expect(tankText(t, 10 * H + 60_000)).toEqual({
      value: '≈ 158 gal', valueSub: '≈ 1,136 mi',
      subtitle: 'Gauge reads E in ≈ 812 mi · 520 mi since the fill-up at 7.2 mpg (the last tank)',
    });
    expect(tankText(t, 12 * H).subtitle).toMatch(/ · driving recorded to \d{1,2}:\d{2} [AP]M$/);
  });
  it('not known: says why', () => {
    const t = { ...base, milesSince: null, recordedTo: null, burnedGal: null, leftGal: null, rangeMi: null, toEMi: null };
    expect(tankText(t, 0)).toEqual({ value: '—', valueSub: '', subtitle: 'Not known yet: no driving recorded since the last full fill-up' });
  });
});

describe('at the end of the route on the map', () => {
  const t = { tank: TANK, fullAt: 0, partialGal: 0, mpg: 7, mpgSource: 'last' as const, milesSince: 280, recordedTo: 0, burnedGal: 40, leftGal: 190, rangeMi: 1330, toEMi: 1015 };
  it('the tank less the route forecast for the miles ahead', () => {
    expect(arrivalAt(t, 120, 830)).toEqual({ value: '≈ 70 gal', subtitle: 'Route forecast: 120 gal for the 830 mi ahead', level: 'ok' });
  });
  it('under what the gauge hides below E: it reads E before you arrive', () => {
    expect(arrivalAt(t, 160, 1100)).toMatchObject({ value: '≈ 30 gal', level: 'warn', subtitle: expect.stringMatching(/^The gauge reads E before you arrive/) });
  });
  it('more than the tank holds: short, fill up on the way', () => {
    expect(arrivalAt(t, 215, 1500)).toMatchObject({ value: '25 gal short', level: 'bad', subtitle: expect.stringMatching(/^Not enough to finish: fill up on the way/) });
  });
  it('nothing without the tank or the forecast', () => {
    expect(arrivalAt({ ...t, leftGal: null }, 120, 830)).toBeNull();
    expect(arrivalAt(t, null, 830)).toBeNull();
  });
});
