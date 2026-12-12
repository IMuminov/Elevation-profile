// Fill-up intervals read the days they span from the bot when those days are not saved here (owner, 2026-12-12).
import { describe, expect, it, vi } from 'vitest';
import type { Fillup } from '../../../src/fuel/fillups';
import { createBotContext, pickBotDay } from '../../../src/trip/botContext';
import type { BotDayInfo } from '../../../src/trip/parse';
import { createTripController } from '../../../src/trip/tripController';
import { TripStore, memoryDayDb } from '../../../src/trip/tripStore';
import type { RecordedDay, TrackPoint } from '../../../src/trip/types';

vi.mock('../../../src/ui/toast', () => ({ toast: () => undefined })); // no DOM here

const HOUR = 3_600_000;
const M_PER_DEG_LNG = 111_320 * Math.cos((35 * Math.PI) / 180);
const info = (date: string, device: string, points: number): BotDayInfo => ({ date, device, points, motion: 0, events: 0, vibration: 0, weather: 0, distanceM: 0, firstTs: null, lastTs: null });
function drive(from: number, to: number, lng0: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let t = from, i = 0; t < to; t += 2000, i++) out.push({ ts: t, lng: lng0 + (18 * i) / M_PER_DEG_LNG, lat: 35, altM: null, speedMps: 9, bearingDeg: 90, hAccM: 4, pressureHpa: null });
  return out;
}
const day = (date: string, points: TrackPoint[]): RecordedDay => ({ date, deviceId: 'p1', source: 'bot', tz: 'UTC', points, motion: [], events: [], vibration: [] });
const THU = Date.UTC(2026, 11, 10), FRI = Date.UTC(2026, 11, 11);
const fill = (id: string, ts: number): Fillup => ({
  id, gallons: 80, pricePerGal: 3.5, totalUsd: 280, retailPerGal: null, receiptNo: null, odometer: null,
  when: new Date(ts).toISOString(), whenIsNow: true, location: { lat: 35, lng: -101, label: null }, addedAt: '',
});

describe('pickBotDay', () => {
  const list = [info('2026-12-10', 'other', 900), info('2026-12-10', 'p1', 500), info('2026-12-09', 'p1', 0)];
  it('the picked day\'s device first, else the fullest; never an empty day', () => {
    expect(pickBotDay(list, '2026-12-10', 'p1')!.device).toBe('p1');
    expect(pickBotDay(list, '2026-12-10', 'x')!.device).toBe('other');
    expect(pickBotDay(list, '2026-12-09', 'p1')).toBeNull();
  });
});

describe('createBotContext', () => {
  it('reads each date once, leaves out dates the bot lacks or fails on, and tries a failure again', async () => {
    let fail = true;
    const botDay = vi.fn(async (date: string) => { if (date === '2026-12-09' && fail) throw new Error('x'); return day(date, []); });
    const ctx = createBotContext({ botDays: () => Promise.resolve([info('2026-12-10', 'p1', 5), info('2026-12-09', 'p1', 5)]), botDay });
    expect((await ctx.days(['2026-12-08', '2026-12-09', '2026-12-10'], 'p1')).map((d) => d.date)).toEqual(['2026-12-10']);
    fail = false;
    expect((await ctx.days(['2026-12-09', '2026-12-10'], 'p1')).map((d) => d.date)).toEqual(['2026-12-09', '2026-12-10']);
    expect(botDay).toHaveBeenCalledTimes(3); // 12-10 once, 12-09 twice
  });
  it('nothing when logged out', async () => {
    expect(await createBotContext({ botDays: () => null, botDay: () => Promise.reject(new Error('no')) }).days(['2026-12-10'], null)).toEqual([]);
  });
});

describe('the Day screen reads the day before from the bot', () => {
  it('Friday alone: the interval from Thursday 3 AM counts Thursday\'s track from the bot', async () => {
    const store = new TripStore(memoryDayDb());
    await store.save([day('2026-12-11', drive(FRI, FRI + 2 * HOUR, -100))]);
    const thu = day('2026-12-10', drive(THU + 3 * HOUR, FRI, -110));
    const botDay = vi.fn(async () => thu);
    const ctl = createTripController({
      store: Promise.resolve(store), syncDays: async () => 0,
      fillups: { all: () => [fill('a', THU + 3 * HOUR), fill('b', FRI + 1.5 * HOUR)], subscribe: () => () => undefined },
      loads: async () => [], search: async () => [], showMap: () => undefined,
      weather: async () => { throw new Error('offline'); },
      model: { sampler: async (pts: unknown[]) => new Float32Array(pts.length).fill(300), client: { run: () => new Promise<null>(() => undefined) } },
      botContext: { botDays: () => Promise.resolve([info('2026-12-10', 'p1', thu.points.length)]), botDay },
      backfill: false,
    });
    const done = (): boolean => (ctl.get().result?.intervals[0]?.coverage ?? 0) > 0.9;
    for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
    const iv = ctl.get().result!.intervals[0]!;
    expect(iv.coverage).toBeGreaterThan(0.95);
    expect(iv.flags.map((f) => f.kind)).toEqual(['outside-days']);
    expect(botDay).toHaveBeenCalledWith('2026-12-10', 'p1');
  }, 10_000);
});
