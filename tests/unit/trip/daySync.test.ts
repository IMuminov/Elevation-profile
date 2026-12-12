import { describe, expect, it } from 'vitest';
import { createDaySync, staleDays } from '../../../src/trip/daySync';
import type { BotDayInfo } from '../../../src/trip/parse';
import type { DaySummary, RecordedDay } from '../../../src/trip/types';
import { TRIP } from '../../../src/config';

const local = (date: string, points: number, device = 'p1'): DaySummary => ({
  key: `trip:day:${device}:${date}`, date, deviceId: device, source: 'bot', points, motion: 0, events: 0, vibration: 0, distanceM: points * 10, firstTs: 0, lastTs: 1, savedAt: 1,
});
const bot = (date: string, points: number, device = 'p1'): BotDayInfo => ({ date, device, points, motion: 0, events: 0, vibration: 0, weather: 0, distanceM: points * 10, firstTs: 0, lastTs: 1 });

describe('staleDays', () => {
  it('only saved days the bot has more of, newest first; a bot-only (or removed) day is not brought back', () => {
    const l = [local('2026-12-11', 100), local('2026-12-10', 500), local('2026-12-09', 50)];
    const b = [bot('2026-12-11', 300), bot('2026-12-10', 500), bot('2026-12-09', 80), bot('2026-12-08', 999)];
    expect(staleDays(l, b).map((d) => d.date)).toEqual(['2026-12-11', '2026-12-09']);
    expect(staleDays(l, b, 1).map((d) => d.date)).toEqual(['2026-12-11']);
  });
});

describe('createDaySync', () => {
  const setup = (loggedIn = true) => {
    let t = 0;
    const saved: RecordedDay[] = [];
    const asked: string[] = [];
    const sync = createDaySync({
      list: async () => [local('2026-12-11', 100), local('2026-12-10', 10)],
      save: async (d) => { saved.push(...d); },
      botDays: () => (loggedIn ? Promise.resolve([bot('2026-12-11', 300), bot('2026-12-10', 20)]) : null),
      botDay: async (date) => { asked.push(date); if (date === '2026-12-10') throw new Error('offline'); return { date } as unknown as RecordedDay; },
      now: () => t,
    });
    return { sync, saved, asked, tick: (ms: number) => { t += ms; } };
  };
  it('re-reads the stale days; a failed one stays as it was', async () => {
    const s = setup();
    expect(await s.sync()).toBe(1);
    expect(s.asked).toEqual(['2026-12-11', '2026-12-10']);
    expect(s.saved).toHaveLength(1);
  });
  it('at most once per interval unless forced; one run at a time; nothing when logged out', async () => {
    const s = setup();
    const [a, b] = [s.sync(), s.sync()];
    expect(a).toBe(b);
    await a;
    expect(await s.sync()).toBe(0);
    s.tick(TRIP.botSync.minIntervalMs);
    expect(await s.sync()).toBe(1);
    expect(await s.sync(true)).toBe(1);
    expect(await setup(false).sync(true)).toBe(0);
  });
});
