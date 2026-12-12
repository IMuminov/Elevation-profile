import { describe, expect, it } from 'vitest';
import { detailLine, parseFillups, wallClock } from '../../../src/fuel/fillups';
import { fillupInstant } from '../../../src/trip/fillupLink';
import { applySettledFuel, fillupDay } from '../../../src/money/settled';
import type { Settlement } from '../../../src/money/settlement';

// The real fill-up of 2026-12-12: saved with Now at 11:09 PM in Salt Lake City (06:09 UTC, already Dec 12 in New York).
const slc = {
  id: 'F1797055798395', gallons: 77.88, pricePerGal: 4.18, totalUsd: 325.54, odometer: 492, engineMinutes: 1058,
  when: '2026-12-12T06:09:56.078Z', whenIsNow: true, tz: 'America/Denver',
  location: { lat: 40.727057, lng: -111.915941, source: 'telegram' }, addedAt: '2026-12-12T06:09:58.395Z',
};

describe('each fill-up has its own time zone', () => {
  it('keeps the bot\'s zone, engine hours and partial mark; drops an unknown zone', () => {
    const [f] = parseFillups([slc]);
    expect([f!.tz, f!.engineMinutes, f!.partial]).toEqual(['America/Denver', 1058, undefined]);
    const [g] = parseFillups([{ ...slc, tz: 'Mars/Olympus', engineMinutes: -1, partial: true }]);
    expect([g!.tz, g!.engineMinutes, g!.partial]).toEqual([null, null, true]);
    expect(detailLine(f!)).toBe('77.9 gal × $4.18 · 492 mi since last fill-up · 17:38 engine hours');
  });
  it('a Now fill-up reads on the clock where it was filled, whatever this device\'s zone', () => {
    expect(wallClock(slc)).toBe('2026-12-11T23:09');
    expect(fillupDay(slc)).toBe('2026-12-11');
  });
  it('a typed time is that place\'s wall clock: its own zone before the trip\'s', () => {
    const typed = { when: '2026-12-11T23:00', whenIsNow: false, tz: 'America/Denver' };
    expect(fillupInstant(typed, 'America/New_York')!.ts).toBe(Date.parse('2026-12-12T06:00:00Z'));
    expect(fillupInstant({ ...typed, tz: null }, 'America/New_York')!.ts).toBe(Date.parse('2026-12-12T04:00:00Z'));
  });
  it('the statement\'s Dec 11 transaction matches it: billed figures applied, nothing added twice', () => {
    const s = { id: 'ST-9', fuel: [{ date: '2026-12-11', city: 'Salt Lake City', state: 'UT', gallons: 77.88, retailUsd: 389.32, invoiceUsd: 325.54 }] } as unknown as Settlement;
    const out = applySettledFuel(parseFillups([slc]), [s]);
    expect(out).toHaveLength(1);
    expect(out[0]!.settlement).toBe('ST-9');
  });
});
