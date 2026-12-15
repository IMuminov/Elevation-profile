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
  /** Why the last `days()` list is not the whole picture (one source missing or failing), in words; null when both asked were read. */
  problem(): string | null;
  /** One day from the source `days()` last named for it (the phone first, the bot if the phone fails). */
  day(date: string, device: string): Promise<RecordedDay>;
}

export function createDaySource(deps: DaySourceDeps): DaySource {
  const from = new Map<string, 'phone' | 'bot'>();
  let problem: string | null = null;
  const why = (r: PromiseSettledResult<unknown>): string => (r.status === 'rejected' && r.reason instanceof Error && r.reason.message ? ` (${r.reason.message})` : '');
  return {
    problem: () => problem,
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
        // the list is only as complete as the sources it could read: say so, so a short list is not mistaken for the whole
        if (native && !loggedIn) problem = 'Not logged in to the bot: only the days on this phone are shown. Log in on Settings to add the days the bot has.';
        else if (native && loggedIn && b.status === 'rejected') problem = `The bot could not be read${why(b)}: only the days on this phone are shown.`;
        else if (native && loggedIn && n.status === 'rejected') problem = `The phone could not be read${why(n)}: only the bot's days are shown.`;
        else problem = null;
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
