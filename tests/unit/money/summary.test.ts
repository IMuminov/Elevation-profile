import { describe, expect, it } from 'vitest';
import type { Load } from '../../../src/loads/api';
import type { WeekMoney } from '../../../src/money/ledger';
import { loadHours, loadRates, usdCents, usdWhole, waitingText, weekBarParts } from '../../../src/money/summary';

describe('usdWhole / usdCents', () => {
  it('whole dollars with separators and a leading minus', () => {
    expect(usdWhole(1486.6)).toBe('$1,487');
    expect(usdWhole(-120.4)).toBe('-$120');
    expect(usdCents(1487.25)).toBe('$1,487.25');
    expect(usdCents(5)).toBe('$5.00');
  });
});

describe('weekBarParts', () => {
  const base = { cutUsd: 216, fuelUsd: 97, defUsd: 3, tollsUsd: 0, fixedUsd: 100, maintUsd: 0, oneOffUsd: 20, netUsd: 1364 } as WeekMoney;
  it('lists the non-zero parts in order, one-offs with maintenance', () => {
    expect(weekBarParts(base).map((p) => [p.label, p.value])).toEqual([['Net', 1364], ['Company', 216], ['Fuel + DEF', 100], ['Fixed', 100], ['Maintenance', 20]]);
  });
  it('a negative or unknown net has no net part', () => {
    expect(weekBarParts({ ...base, netUsd: -50 }).some((p) => p.label === 'Net')).toBe(false);
    expect(weekBarParts({ ...base, netUsd: null, fuelUsd: null }).find((p) => p.label === 'Fuel + DEF')?.value).toBe(3);
  });
  it('no two parts share a colour', () => {
    const parts = weekBarParts({ ...base, tollsUsd: 40, truckMileageUsd: 30, maintUsd: 10 });
    expect(parts).toHaveLength(7);
    expect(new Set(parts.map((p) => p.tone)).size).toBe(7);
  });
});

describe('loadHours / loadRates', () => {
  const stop = (when: string) => ({ when, address: null, zip: null });
  const l = { id: 'a', rate: 1000, pickup: stop('12-08-2026 08:00'), delivery: stop('12-08-2026 18:00') } as unknown as Load;
  it('hours from pickup start to delivery end', () => expect(loadHours(l)).toBeCloseTo(10, 6));
  it('no dates or a negative span gives null', () => {
    expect(loadHours({ ...l, delivery: null })).toBeNull();
    expect(loadHours({ ...l, delivery: stop('12-07-2026 08:00') })).toBeNull();
  });
  it('per mile and per hour need a net; never divide by missing', () => {
    const r = loadRates(l, { netUsd: 400, loadedMiles: 200 });
    expect(r.perMile).toBe(2);
    expect(r.perHour).toBeCloseTo(40, 6);
    expect(loadRates(l, { netUsd: null, loadedMiles: 200 })).toEqual({ perMile: null, perHour: null });
    expect(loadRates(l, { netUsd: 400, loadedMiles: null }).perMile).toBeNull();
  });
});

describe('waitingText', () => {
  it('names the loads that keep the net from being final, or null when none', () => {
    expect(waitingText(0, 0)).toBeNull();
    expect(waitingText(1, 0)).toBe('1 load waiting for fuel');
    expect(waitingText(2, 1)).toBe('2 loads waiting for fuel · 1 load with no rate');
    expect(waitingText(0, 3)).toBe('3 loads with no rate');
  });
});
