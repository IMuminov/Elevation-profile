// The days around the picked ones that are on the bot but not saved on this device, read for the fill-up intervals only
// (owner, 2026-12-12: an interval that began the day before still showed a few percent of track when that day had not
// been saved here). Kept in memory, not saved: a day removed on this device is not brought back (as daySync).
import type { BotDayInfo } from './parse';
import type { RecordedDay } from './types';

export interface BotContextDeps {
  /** The bot's day list; null when not logged in. */
  botDays(): Promise<BotDayInfo[]> | null;
  botDay(date: string, device: string): Promise<RecordedDay>;
}

export interface BotContext {
  /** The bot's copy of each date (the `device`'s when it has one, else the fullest); dates it lacks or fails on are left out. */
  days(dates: readonly string[], device: string | null): Promise<RecordedDay[]>;
  /** Forgets the bot's list and the days read (Refresh). */
  reset(): void;
}

/** The bot copy to read for `date`: the picked day's device when the bot has that date from it, else the most points. Pure. */
export function pickBotDay(list: readonly BotDayInfo[], date: string, device: string | null): BotDayInfo | null {
  const same = list.filter((b) => b.date === date && b.points > 0);
  return same.find((b) => b.device === device) ?? same.sort((a, b) => b.points - a.points)[0] ?? null;
}

export function createBotContext(deps: BotContextDeps): BotContext {
  let list: Promise<BotDayInfo[]> | null = null;
  const read = new Map<string, Promise<RecordedDay>>(); // date:device:points → the day (a day with more points is read again)
  return {
    async days(dates, device) {
      if (!dates.length) return [];
      if (!list) {
        const l = deps.botDays();
        if (!l) return [];
        list = l.catch((e: unknown) => { list = null; throw e; });
      }
      let bot: BotDayInfo[];
      try { bot = await list; } catch { return []; }
      const out: RecordedDay[] = [];
      for (const date of dates) {
        const b = pickBotDay(bot, date, device);
        if (!b) continue;
        const k = `${b.date}:${b.device}:${b.points}`;
        let p = read.get(k);
        if (!p) { p = deps.botDay(b.date, b.device); read.set(k, p); }
        try { out.push(await p); } catch { read.delete(k); }
      }
      return out;
    },
    reset() { list = null; read.clear(); },
  };
}
