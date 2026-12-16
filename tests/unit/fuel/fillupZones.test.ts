import { describe, expect, it } from 'vitest';
import { detailLine, parseFillups, wallClock } from '../../../src/fuel/fillups';
import { fillupInstant } from '../../../src/trip/fillupLink';
import { applySettledFuel, fillupDay } from '../../../src/money/settled';
import type { Settlement } from '../../../src/money/settlement';

// A made-up fill-up: saved with Now at 10:40 PM in Mountain time (05:40 UTC, already Nov 27 in New York).
const slc = {
  id: 'F1700000000007', gallons: 82.4, pricePerGal: 4.15, totalUsd: 341.96, odometer: 505, engineMinutes: 980,
  when: '2026-11-27T05:40:00.000Z', whenIsNow: true, tz: 'America/Denver',
  location: { lat: 39.06, lng: -108.55, source: 'telegram' }, addedAt: '2026-11-27T05:40:02.000Z',
};

describe('each fill-up has its own time zone', () => {
  it('keeps the bot\'s zone, engine hours and partial mark; drops an unknown zone', () => {
    const [f] = parseFillups([slc]);
    expect([f!.tz, f!.engineMinutes, f!.partial]).toEqual(['America/Denver', 980, undefined]);
    const [g] = parseFillups([{ ...slc, tz: 'Mars/Olympus', engineMinutes: -1, partial: true }]);
    expect([g!.tz, g!.engineMinutes, g!.partial]).toEqual([null, null, true]);
    expect(detailLine(f!)).toBe('82.4 gal × $4.15 · 505 mi since last fill-up · 16:20 engine hours');
  });
  it('a Now fill-up reads on the clock where it was filled, whatever this device\'s zone', () => {
    expect(wallClock(slc)).toBe('2026-11-26T22:40');
    expect(fillupDay(slc)).toBe('2026-11-26');
  });
  it('a typed time is that place\'s wall clock: its own zone before the trip\'s', () => {
    const typed = { when: '2026-11-26T23:00', whenIsNow: false, tz: 'America/Denver' };
    expect(fillupInstant(typed, 'America/New_York')!.ts).toBe(Date.parse('2026-11-27T06:00:00Z'));
    expect(fillupInstant({ ...typed, tz: null }, 'America/New_York')!.ts).toBe(Date.parse('2026-11-27T04:00:00Z'));
  });
  it('the statement\'s transaction of that evening matches it: billed figures applied, nothing added twice', () => {
    const s = { id: 'ST-9', fuel: [{ date: '2026-11-26', city: 'Grand Junction', state: 'CO', gallons: 82.4, retailUsd: 395.52, invoiceUsd: 341.96 }] } as unknown as Settlement;
    const out = applySettledFuel(parseFillups([slc]), [s]);
    expect(out).toHaveLength(1);
    expect(out[0]!.settlement).toBe('ST-9');
  });
});
