// Keeps the recorded days saved on this device up to date with the bot. A day saved while it was still being recorded
// (or before its last uploads arrived) is only part of the day; the bot keeps receiving the rest. Fuel → Days reads the
// saved copies, so without this it showed the part (e.g. 169 mi) while Settings → Trip recorder showed the bot's whole
// day (534 mi). Only days already saved here are refreshed: a day removed on this device is not brought back.
import { TRIP } from '../config';
import { dayRows } from './dayList';
import type { BotDayInfo } from './parse';
import type { DaySummary, RecordedDay } from './types';

/** The saved days the bot has more of, newest first, at most `max`. Pure. */
export function staleDays(local: readonly DaySummary[], bot: readonly BotDayInfo[], max: number = TRIP.botSync.maxDaysPerSync): BotDayInfo[] {
  return dayRows(local, bot).filter((r) => r.local && r.bot && r.botNewer).map((r) => r.bot!).slice(0, max);
}

export interface DaySyncDeps {
  list(): Promise<DaySummary[]>;
  save(days: readonly RecordedDay[]): Promise<unknown>;
  /** The bot's day list; null when not logged in (nothing to do). */
  botDays(): Promise<BotDayInfo[]> | null;
  botDay(date: string, device: string): Promise<RecordedDay>;
  now?(): number;
}

/**
 * Returns a function that refreshes stale saved days from the bot: one run at a time, at most once per
 * `TRIP.botSync.minIntervalMs` unless forced. Resolves to the number of days refreshed; failures are quiet (the saved
 * copy stays and is tried again next time).
 */
export function createDaySync(deps: DaySyncDeps): (force?: boolean) => Promise<number> {
  let running: Promise<number> | null = null;
  let last = -Infinity;
  const now = deps.now ?? Date.now;
  return (force = false) => {
    if (running) return running;
    if (!force && now() - last < TRIP.botSync.minIntervalMs) return Promise.resolve(0);
    const listing = deps.botDays();
    if (!listing) return Promise.resolve(0);
    last = now();
    running = (async () => {
      let n = 0;
      try {
        const stale = staleDays(await deps.list(), await listing);
        for (const b of stale) {
          try { await deps.save([await deps.botDay(b.date, b.device)]); n++; } catch { /* kept as it was; next time */ }
        }
      } catch { /* the bot could not be read: the saved days stay */ }
      return n;
    })().finally(() => { running = null; });
    return running;
  };
}
