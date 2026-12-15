import { describe, expect, it } from 'vitest';
import { createDaySource, mergeDays, type DaySourceDeps } from '../../../src/trip/daySource';
import type { BotDayInfo } from '../../../src/trip/parse';
import type { RecordedDay } from '../../../src/trip/types';

const d = (date: string, device = 'p1', points = 1): BotDayInfo => ({ date, device, points, motion: 0, events: 0, vibration: 0, weather: 0, distanceM: 0, firstTs: null, lastTs: null });
const rec = (date: string, from: string): RecordedDay => ({ date, deviceId: 'p1', source: 'bot', tz: from, points: [], motion: [], events: [], vibration: [] });

describe('mergeDays', () => {
  const phone = [d('2026-12-10', 'p1', 50), d('2026-12-09')];
  const bot = [d('2026-12-10', 'p1', 40), d('2026-11-01'), d('2026-12-10', 'other')];
  it('a day on the phone wins; days only on the bot come from the bot; newest first', () => {
    const m = mergeDays({ native: true, loggedIn: true }, phone, bot);
    expect(m.map((x) => [x.date, x.device, x.points, x.source])).toEqual([
      ['2026-12-10', 'other', 1, 'bot'], ['2026-12-10', 'p1', 50, 'phone'], ['2026-12-09', 'p1', 1, 'phone'], ['2026-11-01', 'p1', 1, 'bot'],
    ]);
  });
  it('not in the app: the phone list is ignored; not logged in: the bot list is ignored', () => {
    expect(mergeDays({ native: false, loggedIn: true }, phone, bot).every((x) => x.source === 'bot')).toBe(true);
    expect(mergeDays({ native: true, loggedIn: false }, phone, bot).map((x) => x.date)).toEqual(['2026-12-10', '2026-12-09']);
    expect(mergeDays({ native: false, loggedIn: false }, phone, bot)).toEqual([]);
  });
});

function setup(o: Partial<DaySourceDeps> = {}) {
  const asked: string[] = [];
  const deps: DaySourceDeps = {
    reachable: () => true, native: async () => true, loggedIn: () => true,
    nativeDays: async () => [d('2026-12-10')], nativeDay: async (date) => { asked.push(`phone ${date}`); return rec(date, 'phone'); },
    botDays: async () => [d('2026-12-10'), d('2026-11-01')], botDay: async (date) => { asked.push(`bot ${date}`); return rec(date, 'bot'); },
    ...o,
  };
  return { src: createDaySource(deps), asked };
}

describe('createDaySource', () => {
  it('reads a day from the phone when the phone has it, and does not ask the bot', async () => {
    const { src, asked } = setup();
    await src.days();
    expect((await src.day('2026-12-10', 'p1')).tz).toBe('phone');
    expect((await src.day('2026-11-01', 'p1')).tz).toBe('bot');
    expect(asked).toEqual(['phone 2026-12-10', 'bot 2026-11-01']);
  });
  it('the day list is the phone\'s when the bot fails, and a failure only when every source failed', async () => {
    const { src } = setup({ botDays: () => Promise.reject(new Error('bot down')) });
    expect((await src.days())!.map((x) => x.source)).toEqual(['phone']);
    const both = setup({ botDays: () => Promise.reject(new Error('bot down')), nativeDays: () => Promise.reject(new Error('app down')) });
    await expect(both.src.days()).rejects.toThrow('bot down');
  });
  it('in the app without a login the phone is enough; in a browser with no login nothing can be asked', async () => {
    const app = setup({ loggedIn: () => false, botDays: () => Promise.reject(new Error('never')) });
    expect((await app.src.days())!.map((x) => x.date)).toEqual(['2026-12-10']);
    expect((await app.src.day('2026-12-10', 'p1')).tz).toBe('phone');
    const browser = setup({ reachable: () => false, native: async () => false, loggedIn: () => false });
    expect(browser.src.days()).toBeNull();
  });
  it('an old app without trip.days: the bot as before', async () => {
    const { src, asked } = setup({ native: async () => false, nativeDays: () => Promise.reject(new Error('never')) });
    expect((await src.days())!.map((x) => x.source)).toEqual(['bot', 'bot']);
    await src.day('2026-12-10', 'p1');
    expect(asked).toEqual(['bot 2026-12-10']);
  });
  it('if the phone cannot read a day it listed, the bot is tried', async () => {
    const { src, asked } = setup({ nativeDay: () => Promise.reject(new Error('app busy')) });
    await src.days();
    expect((await src.day('2026-12-10', 'p1')).tz).toBe('bot');
    expect(asked).toEqual(['bot 2026-12-10']);
  });
});

describe('createDaySource.problem', () => {
  it('is null when the phone and the bot were both read', async () => {
    const { src } = setup();
    await src.days();
    expect(src.problem()).toBeNull();
  });
  it('says so when the app is not logged in to the bot (only the phone\'s days)', async () => {
    const { src } = setup({ loggedIn: () => false });
    await src.days();
    expect(src.problem()).toMatch(/Not logged in to the bot/);
  });
  it('says so when the bot fails but the phone answers, and the other way round', async () => {
    const a = setup({ botDays: async () => { throw new Error('timeout'); } });
    expect((await a.src.days())!.map((x) => x.date)).toEqual(['2026-12-10']);
    expect(a.src.problem()).toMatch(/The bot could not be read \(timeout\)/);
    const b = setup({ nativeDays: async () => { throw new Error('no bridge'); } });
    await b.src.days();
    expect(b.src.problem()).toMatch(/The phone could not be read \(no bridge\)/);
  });
  it('a browser (no app) with the bot read has nothing to report', async () => {
    const { src } = setup({ native: async () => false });
    await src.days();
    expect(src.problem()).toBeNull();
  });
});
