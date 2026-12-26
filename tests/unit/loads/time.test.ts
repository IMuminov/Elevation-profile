import { describe, expect, it } from 'vitest';
import type { Stop } from '../../../src/loads/api';
import { parseStopWhen, stopInstant, wallToEpoch, zoneForState } from '../../../src/loads/time';

const stop = (when: string | null, address: string | null = null): Stop => ({ when, address, zip: null });

describe('parseStopWhen', () => {
  it('reads the formats the bot writes', () => {
    expect(parseStopWhen('12-06-2026 asap')).toEqual({ date: '2026-12-06', minutes: null, endMinutes: null });
    expect(parseStopWhen('12/08/26 @ 21:00')).toEqual({ date: '2026-12-08', minutes: 1260, endMinutes: 1260 });
    expect(parseStopWhen('12-01-2026')).toEqual({ date: '2026-12-01', minutes: null, endMinutes: null });
    expect(parseStopWhen('12-06-2026 18:30')).toEqual({ date: '2026-12-06', minutes: 1110, endMinutes: 1110 });
  });
  it('reads a time range as first and last time', () => {
    expect(parseStopWhen('12/08/2026 08:00-14:00')).toEqual({ date: '2026-12-08', minutes: 480, endMinutes: 840 });
    expect(parseStopWhen('12/08/2026 8:00 AM - 2:30 PM')).toEqual({ date: '2026-12-08', minutes: 480, endMinutes: 870 });
  });
  it('is null for anything that is not a real date or time', () => {
    for (const w of [null, '', 'asap', '13-45-2026', '02-30-2026', '12-06-2026 25:00', '12-06-2026 10:75']) expect(parseStopWhen(w)).toBeNull();
  });
});

describe('zoneForState', () => {
  it('maps states to a zone, split states to their main one, unknown to undefined', () => {
    expect(zoneForState('NJ')).toBe('America/New_York');
    expect(zoneForState('wi')).toBe('America/Chicago');
    expect(zoneForState('AZ')).toBe('America/Phoenix');
    expect(zoneForState('IN')).toBe('America/Indiana/Indianapolis');
    expect(zoneForState('ZZ')).toBeUndefined();
    expect(zoneForState(null)).toBeUndefined();
  });
});

describe('wallToEpoch', () => {
  it('handles winter and summer offsets', () => {
    expect(wallToEpoch('2026-12-08', 21 * 60, 'America/New_York')).toBe(Date.UTC(2026, 11, 9, 2, 0));
    expect(wallToEpoch('2026-07-08', 21 * 60, 'America/New_York')).toBe(Date.UTC(2026, 6, 9, 1, 0));
    expect(wallToEpoch('2026-12-08', 0, 'UTC')).toBe(Date.UTC(2026, 11, 8));
  });
  it('is right on the days the clocks change (New York)', () => {
    // 2026-03-08: spring forward at 02:00 EST. 01:00 is EST (UTC-5), 12:00 is EDT (UTC-4).
    expect(wallToEpoch('2026-03-08', 60, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 6, 0));
    expect(wallToEpoch('2026-03-08', 12 * 60, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 16, 0));
    // 2026-11-01: fall back at 02:00 EDT. 00:30 is EDT (UTC-4), 12:00 is EST (UTC-5).
    expect(wallToEpoch('2026-11-01', 30, 'America/New_York')).toBe(Date.UTC(2026, 10, 1, 4, 30));
    expect(wallToEpoch('2026-11-01', 12 * 60, 'America/New_York')).toBe(Date.UTC(2026, 10, 1, 17, 0));
  });
});

describe('stopInstant', () => {
  const nj = '100 TEST RD JERSEY CITY, NJ 07097';
  const wi = '500 E SAMPLE AVE OAK CREEK, WI 53154';
  it('uses the stop\'s own time zone, 00:00 for a pickup date and 23:59 for a delivery date', () => {
    expect(stopInstant(stop('12-06-2026 asap', nj), 'start')).toBe(Date.UTC(2026, 11, 6, 5, 0));
    expect(stopInstant(stop('12-06-2026 18:30', wi), 'end')).toBe(Date.UTC(2026, 11, 7, 0, 30));
    expect(stopInstant(stop('12-06-2026', wi), 'end')).toBe(Date.UTC(2026, 11, 7, 5, 59));
  });
  it('takes the first time of a range for a start and the last for an end', () => {
    expect(stopInstant(stop('12/08/2026 08:00-14:00', nj), 'start')).toBe(Date.UTC(2026, 11, 8, 13, 0));
    expect(stopInstant(stop('12/08/2026 08:00-14:00', nj), 'end')).toBe(Date.UTC(2026, 11, 8, 19, 0));
  });
  it('is null without a date', () => {
    expect(stopInstant(stop('asap', nj), 'start')).toBeNull();
    expect(stopInstant(null, 'end')).toBeNull();
  });
});

describe('times as brokers really write them', () => {
  it('an hour alone with am/pm is a time', () => {
    expect(parseStopWhen('12-03-2026 10pm')).toEqual({ date: '2026-12-03', minutes: 22 * 60, endMinutes: 22 * 60 });
    expect(parseStopWhen('12/03/2026 6 AM - 2 p.m.')).toEqual({ date: '2026-12-03', minutes: 6 * 60, endMinutes: 14 * 60 });
    expect(parseStopWhen('12-03-2026 12am')?.minutes).toBe(0);
  });
  it('a 24-hour time that also says am/pm is read on its 24-hour clock, not thrown away with its date', () => {
    expect(parseStopWhen('12-04-2026 21:30pm')).toEqual({ date: '2026-12-04', minutes: 21 * 60 + 30, endMinutes: 21 * 60 + 30 });
    expect(parseStopWhen('12-04-2026 00:15 am')?.minutes).toBe(15);
  });
  it('a bare number is still not a time, and an impossible hour is still refused', () => {
    expect(parseStopWhen('12-06-2026 asap')).toEqual({ date: '2026-12-06', minutes: null, endMinutes: null });
    expect(parseStopWhen('12-06-2026 dock 14')).toEqual({ date: '2026-12-06', minutes: null, endMinutes: null });
    expect(parseStopWhen('12-06-2026 25:00pm')).toBeNull();
    expect(parseStopWhen('12-06-2026 14pm')).toBeNull();
  });
});

describe('windows over midnight, two dates and four-digit times', () => {
  const st = (when: string) => ({ when, address: null, zip: null, state: 'NJ' }) as Parameters<typeof stopInstant>[0];
  it('ends the next day, or on the second date written', () => {
    expect(parseStopWhen('12/08/2026 22:00-06:00')).toEqual({ date: '2026-12-08', minutes: 1320, endMinutes: 360, endDate: '2026-12-09' });
    expect(parseStopWhen('12/08/2026 08:00 - 12/10/2026 14:00')).toEqual({ date: '2026-12-08', minutes: 480, endMinutes: 840, endDate: '2026-12-10' });
    expect(stopInstant(st('12/08/2026 22:00-06:00'), 'end')! - stopInstant(st('12/08/2026 22:00-06:00'), 'start')!).toBe(8 * 3_600_000);
  });
  it('reads 0800-1400 and 24:00', () => {
    expect(parseStopWhen('12/08/2026 0800-1400')).toEqual({ date: '2026-12-08', minutes: 480, endMinutes: 840 });
    expect(parseStopWhen('12/08/2026 1400')).toEqual({ date: '2026-12-08', minutes: null, endMinutes: null });
    expect(parseStopWhen('12/08/2026 08:00-24:00')).toEqual({ date: '2026-12-08', minutes: 480, endMinutes: 1440 });
  });
});
