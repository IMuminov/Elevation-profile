// The rows of the "Recorded days" list (pure): the days saved on this device and the days on the bot, one row per
// device and date.
import { M_PER_MI } from '../util/units';
import type { BotDayInfo } from './parse';
import { dayKey, type DaySummary } from './types';

export interface DayRow {
  key: string;
  date: string;
  deviceId: string;
  /** Saved on this device (drawn without asking the bot). */
  local: DaySummary | null;
  /** On the bot, when its list was read. */
  bot: BotDayInfo | null;
  /** The bot has more rows than the saved copy (the day was still being recorded when saved). */
  botNewer: boolean;
  distanceM: number;
  firstTs: number | null;
  lastTs: number | null;
  points: number;
}

export function dayRows(local: readonly DaySummary[], bot: readonly BotDayInfo[]): DayRow[] {
  const by = new Map<string, DayRow>();
  for (const s of local) {
    by.set(s.key, { key: s.key, date: s.date, deviceId: s.deviceId, local: s, bot: null, botNewer: false, distanceM: s.distanceM, firstTs: s.firstTs, lastTs: s.lastTs, points: s.points });
  }
  for (const b of bot) {
    const key = dayKey(b.device, b.date);
    const had = by.get(key);
    if (had) {
      had.bot = b;
      had.botNewer = b.points + b.motion + b.events + b.vibration > (had.local ? had.local.points + had.local.motion + had.local.events + had.local.vibration : 0);
      if (had.botNewer) Object.assign(had, { distanceM: b.distanceM, firstTs: b.firstTs, lastTs: b.lastTs, points: b.points });
    } else {
      by.set(key, { key, date: b.date, deviceId: b.device, local: null, bot: b, botNewer: true, distanceM: b.distanceM, firstTs: b.firstTs, lastTs: b.lastTs, points: b.points });
    }
  }
  return [...by.values()].sort((a, b) => b.date.localeCompare(a.date) || a.deviceId.localeCompare(b.deviceId));
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-10 → "Thu, Dec 10" (the calendar date as written; no time zone involved). */
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAY[wd]}, ${MONTH[m - 1]} ${d}`;
}

/** "142 mi · 9.5 h recorded · 31,200 fixes" (imperial, as the rest of the Trips page). */
export function detailLabel(r: Pick<DayRow, 'distanceM' | 'firstTs' | 'lastTs' | 'points'>): string {
  const mi = r.distanceM / M_PER_MI;
  const parts = [`${mi >= 10 ? Math.round(mi).toLocaleString('en-US') : mi.toFixed(1)} mi`];
  if (r.firstTs !== null && r.lastTs !== null && r.lastTs > r.firstTs) parts.push(`${((r.lastTs - r.firstTs) / 3600e3).toFixed(1)} h recorded`);
  parts.push(`${r.points.toLocaleString('en-US')} GPS fixes`);
  return parts.join(' · ');
}

/** Where the row's data is, in words. */
export function whereLabel(r: DayRow): string {
  if (r.bot?.source === 'phone') return r.local ? (r.botNewer ? 'Saved here · newer on this phone' : 'Saved here · on this phone') : 'On this phone';
  if (r.local && r.bot) return r.botNewer ? 'Saved here · more on the bot' : 'Saved here · on the bot';
  if (r.local) return r.local.source === 'file' ? 'Imported from files' : 'Saved here';
  return 'On the bot';
}
