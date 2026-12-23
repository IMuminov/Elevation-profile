import { describe, expect, it } from 'vitest';
import { ENTRY } from '../../../src/config';
import { checkFuel, fuelBody, parseEngineHours, totalLine, type FuelInput } from '../../../src/entry/fuelForm';

const NOW = new Date(2026, 11, 14, 15, 0);
const ok: FuelInput = { gauge: null, gallons: '112.4', partial: false, price: '3.459', tripMiles: '', engineHours: '', when: 'now', place: 'here' };
const check = (over: Partial<FuelInput>) => checkFuel({ ...ok, ...over }, ENTRY.fuel, NOW);

describe('checkFuel', () => {
  it('accepts a plain fill-up and builds what the bot reads', () => {
    const r = check({});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(fuelBody('abcdefgh', r.fields, { lat: 1.5, lng: -2.5 })).toEqual({
      id: 'abcdefgh', gallons: 112.4, partial: false, pricePerGal: 3.459, odometer: null, engineMinutes: null, when: null, place: { lat: 1.5, lng: -2.5 },
    });
  });
  it('sends the gauge only when it was set (0 = E counts)', () => {
    for (const gauge of [0, 35]) {
      const r = check({ gauge });
      expect(r.ok && fuelBody('abcdefgh', r.fields, { text: 'x' }).gaugePct).toBe(gauge);
    }
    const none = check({});
    expect(none.ok && 'gaugePct' in fuelBody('abcdefgh', none.fields, { text: 'x' })).toBe(false);
  });
  it('reads optional fields, a picked time and a typed place', () => {
    const r = check({ partial: true, tripMiles: '470.34', engineHours: '12:34', when: { date: '2026-12-14', time: '08:30' }, place: { text: ' Dallas, TX ' } });
    expect(r).toEqual({ ok: true, fields: { gaugePct: null, gallons: 112.4, partial: true, pricePerGal: 3.459, odometer: 470.3, engineMinutes: 754, when: '2026-12-14T08:30', place: { text: 'Dallas, TX' } } });
  });
  it.each([['0'], ['501'], ['abc'], ['']])('refuses gallons %j', (g) => {
    const r = check({ gallons: g });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.gallons).toMatch(/^Gallons:/);
  });
  it.each([['0.4'], ['21'], ['x']])('refuses price %j', (p) => {
    const r = check({ price: p });
    expect(!r.ok && r.errors.price).toMatch(/^Price:/);
  });
  it('refuses trip miles over a tank, and bad engine hours', () => {
    const a = check({ tripMiles: '3001' });
    expect(!a.ok && a.errors.tripMiles).toMatch(/more than one tank/);
    const b = check({ engineHours: '12:75' });
    expect(!b.ok && b.errors.engineHours).toMatch(/^Engine hours:/);
  });
  it('refuses a time in the future, an invalid date, and an empty typed place', () => {
    expect(!check({ when: { date: '2026-12-20', time: '08:00' } }).ok).toBe(true);
    expect(!check({ when: { date: '2026-02-31', time: '08:00' } }).ok).toBe(true);
    const p = check({ place: { text: '  ' } });
    expect(!p.ok && p.errors.place).toMatch(/^Where:/);
  });
});

describe('parseEngineHours', () => {
  it.each([['12:34', 754], ['12;34', 754], ['34', 34], ['234', 154], ['1234', 754], ['12345', 7425], ['0:05', 5]])('%s', (t, m) => expect(parseEngineHours(t)).toBe(m));
  it.each([['1:5'], ['75'], ['abc'], ['1'], ['']])('refuses %j', (t) => expect(parseEngineHours(t)).toBeNull());
});

describe('totalLine', () => {
  it('shows the total once both numbers are good', () => {
    expect(totalLine('112.4', '3.459')).toBe('Total $388.79');
    expect(totalLine('112.4', '')).toBe('');
  });
});
