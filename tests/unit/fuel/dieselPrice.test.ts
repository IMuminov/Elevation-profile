import { describe, expect, it } from 'vitest';
import { basisText, dieselPriceAt, fillupInstant } from '../../../src/fuel/dieselPrice';
import type { Fillup } from '../../../src/fuel/fillups';

const fill = (id: string, iso: string, gallons: number, pricePerGal: number): Fillup => ({
  id, gallons, pricePerGal, totalUsd: gallons * pricePerGal, retailPerGal: null, receiptNo: null, odometer: null,
  when: iso, whenIsNow: true, location: { lat: null, lng: null, label: null }, addedAt: iso,
});
const at = (iso: string): number => Date.parse(iso);

describe('fillupInstant', () => {
  it('reads a "Now" instant, and a typed date/time on the device clock', () => {
    expect(fillupInstant({ when: '2026-12-04T15:00:00.000Z', whenIsNow: true })).toBe(at('2026-12-04T15:00:00.000Z'));
    expect(fillupInstant({ when: '2026-12-08T15:45', whenIsNow: false })).toBe(new Date(2026, 11, 8, 15, 45).getTime());
    expect(fillupInstant({ when: '2026-12-08', whenIsNow: false })).toBe(new Date(2026, 11, 8, 0, 0).getTime());
    expect(fillupInstant({ when: 'soon', whenIsNow: false })).toBeNull();
  });
});

describe('dieselPriceAt', () => {
  const list = [
    fill('a', '2026-11-20T12:00:00Z', 100, 3.5),
    fill('b', '2026-11-25T12:00:00Z', 100, 3.7),
    fill('c', '2026-11-28T12:00:00Z', 100, 3.9),
    fill('d', '2026-12-04T12:00:00Z', 139.478, 4.2),
    fill('e', '2026-12-09T12:00:00Z', 127.081, 3.92),
  ];

  it('averages, weighted by gallons, the fill-ups in the 7 days counting back from the delivery', () => {
    const b = dieselPriceAt(list, at('2026-12-10T20:00:00Z'))!;
    expect(b.method).toBe('window');
    expect(b.count).toBe(2);
    expect(b.pricePerGal).toBeCloseTo((139.478 * 4.2 + 127.081 * 3.92) / (139.478 + 127.081), 6);
  });

  it('counts the delivery moment and exactly 7 days back, but nothing after the delivery', () => {
    expect(dieselPriceAt(list, at('2026-12-09T12:00:00Z'))!.count).toBe(2);
    expect(dieselPriceAt(list, at('2026-12-11T12:00:00Z'))!.count).toBe(2); // d is exactly 7 days back
    const b = dieselPriceAt(list, at('2026-12-08T12:00:00Z'))!;
    expect(b.count).toBe(1); // only d: c is more than 7 days back, e is after the delivery
    expect(b.pricePerGal).toBeCloseTo(4.2, 6);
  });

  it('with no fill-up in the window, averages the last 3 before it', () => {
    const b = dieselPriceAt(list, at('2026-12-25T12:00:00Z'))!;
    expect(b.method).toBe('before');
    expect(b.count).toBe(3);
    expect(b.pricePerGal).toBeCloseTo((100 * 3.9 + 139.478 * 4.2 + 127.081 * 3.92) / 366.559, 6);
  });

  it('before the very first fill-up, averages the first 3', () => {
    const b = dieselPriceAt(list, at('2026-11-01T12:00:00Z'))!;
    expect(b.method).toBe('after');
    expect(b.pricePerGal).toBeCloseTo(3.7, 6);
  });

  it('has no price without fill-ups, and skips unreadable or zero ones', () => {
    expect(dieselPriceAt([], Date.now())).toBeNull();
    expect(dieselPriceAt([{ ...fill('x', 'never', 50, 4), whenIsNow: false }], Date.now())).toBeNull();
    expect(dieselPriceAt([fill('z', '2026-12-09T12:00:00Z', 0, 4)], at('2026-12-10T00:00:00Z'))).toBeNull();
  });

  it('describes where the price came from', () => {
    expect(basisText(dieselPriceAt(list, at('2026-12-10T20:00:00Z'))!)).toMatch(/^average of 2 fill-ups .*, in the 7 days before delivery$/);
    expect(basisText(dieselPriceAt(list, at('2026-12-25T12:00:00Z'))!, 'today')).toMatch(/^no fill-up in the 7 days before today: average of the last 3 fill-ups/);
  });
});
