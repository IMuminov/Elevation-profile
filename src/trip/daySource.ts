// Where a recorded day is read from. Inside the app the phone has every day it recorded (uploaded or not), so a day
// the phone has is read from the phone and the bot is not asked for it; days only the bot has (older than the phone
// keeps, or from another device) come from the bot. In a browser there is only the bot, as before.
import { dayKey, type RecordedDay } from './types';
import type { BotDayInfo } from './parse';

/** One list: a day on the phone wins; days only on the bot are added. Each entry says where it is read. Pure. */
export function mergeDays(use: { native: boolean; loggedIn: boolean }, nativeDays: readonly BotDayInfo[], botDays: readonly BotDayInfo[]): BotDayInfo[] {
  const out = new Map<string, BotDayInfo>();
  if (use.native) for (const d of nativeDays) out.set(dayKey(d.device, d.date), { ...d, source: 'phone' });
  if (use.loggedIn) for (const d of botDays) if (!out.has(dayKey(d.device, d.date))) out.set(dayKey(d.device, d.date), { ...d, source: 'bot' });
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date) || a.device.localeCompare(b.device));
}

export interface DaySourceDeps {
  /** Something can be read: the app is here, or the bot login is saved. */
  reachable(): boolean;
  /** The app can read days (its method list has `trip.days`). */
  native(): Promise<boolean>;
  loggedIn(): boolean;
  nativeDays(): Promise<BotDayInfo[]>;
  nativeDay(date: string, device: string): Promise<RecordedDay>;
  botDays(): Promise<BotDayInfo[]>;
  botDay(date: string, device: string): Promise<RecordedDay>;
}

export interface DaySource {
  /** Whether anything can be asked at all (shows "Check the bot"). */
  reachable(): boolean;
  /** The merged day list; null when nothing can be asked. Fails only when every source asked failed. */
  days(): Promise<BotDayInfo[]> | null;
  /** One day from the source `days()` last named for it (the phone first, the bot if the phone fails). */
  day(date: string, device: string): Promise<RecordedDay>;
}

export function createDaySource(deps: DaySourceDeps): DaySource {
  const from = new Map<string, 'phone' | 'bot'>();
  return {
    reachable: () => deps.reachable(),
    days() {
      if (!deps.reachable()) return null;
      return (async () => {
        const native = await deps.native();
        const loggedIn = deps.loggedIn();
        const [n, b] = await Promise.allSettled([native ? deps.nativeDays() : Promise.resolve([]), loggedIn ? deps.botDays() : Promise.resolve([])]);
        const asked = (native ? 1 : 0) + (loggedIn ? 1 : 0);
        const ok = (native && n.status === 'fulfilled' ? 1 : 0) + (loggedIn && b.status === 'fulfilled' ? 1 : 0);
        if (asked > 0 && ok === 0) throw (b.status === 'rejected' && loggedIn ? b.reason : (n as PromiseRejectedResult).reason) as unknown;
        const merged = mergeDays({ native, loggedIn }, n.status === 'fulfilled' ? n.value : [], b.status === 'fulfilled' ? b.value : []);
        from.clear();
        for (const d of merged) from.set(dayKey(d.device, d.date), d.source ?? 'bot');
        return merged;
      })();
    },
    async day(date, device) {
      const where = from.get(dayKey(device, date)) ?? (deps.loggedIn() ? 'bot' : 'phone');
      if (where === 'bot') return deps.botDay(date, device);
      try { return await deps.nativeDay(date, device); } catch (e) {
        if (deps.loggedIn()) return deps.botDay(date, device); // the phone could not read it: the bot may have it
        throw e;
      }
    },
  };
}
