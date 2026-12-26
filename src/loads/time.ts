// Reads the dates and times a load message writes for a stop and turns them into absolute instants (epoch ms).
import { LOADS_UI, STATE_ZONES } from '../config';
import { zoneAt } from '../util/placeTime';
import type { Stop } from './api';
import { pinOf } from './pin';
import { placeOf } from './summary';

export interface StopWhen {
  /** Calendar date at the stop, as written: 'YYYY-MM-DD'. */
  date: string;
  /** First time written (minutes after midnight), or null when the text has no time. */
  minutes: number | null;
  /** Last time written (the end of a range like "08:00-14:00"); equals `minutes` for a single time. */
  endMinutes: number | null;
  /** The date the last time is on: the text's second date, or the day after `date` for a window over midnight ("22:00-06:00"); absent when it is `date`. */
  endDate?: string;
}

/** "21:00", "6:30 AM", "10:30 am", and an hour alone when am/pm says it is a time: "10pm", "3 p.m.". */
/** "0800-1400": a range in four digits (a bare "1400" stays no time), read only where no time is written with a colon or am/pm. */
const TIME4 = /(?<![\d:/-])([01]\d|2[0-4])([0-5]\d)\s*(?:-|to)\s*([01]\d|2[0-4])([0-5]\d)(?![\d:/])/gi;
const DATE = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/;
const TIME = /\b(\d{1,2}):(\d{2})(?:\s*([ap])\.?m\b\.?)?|\b(\d{1,2})\s*([ap])\.?m\b\.?/gi;

/**
 * "12-06-2026 asap", "12/08/26 @ 21:00", "12/08/2026 08:00-14:00", "12-03-2026 10pm". Month first; two-digit years are
 * 20xx; an optional am/pm. A 24-hour time that also says am/pm ("21:30pm", as some brokers write it) is read on its
 * 24-hour clock: the hour already says which half of the day it is. Anything that is not a real calendar date or time
 * is null (never guessed).
 */
export function parseStopWhen(when: string | null | undefined): StopWhen | null {
  const m = when?.match(DATE);
  if (!m || m.index === undefined) return null;
  const date = dateOf(m);
  if (date === null) return null;
  const rest = when!.slice(m.index + m[0].length);
  const m2 = rest.match(DATE);
  const second = m2 ? dateOf(m2) : null;
  const times = timesIn(rest.replace(new RegExp(DATE, 'g'), ' '));
  if (times === null) return null;
  const minutes = times[0] ?? null, endMinutes = times.length ? times[times.length - 1]! : null;
  const endDate = second !== null && second >= date ? second : minutes !== null && endMinutes! < minutes ? nextDay(date) : date;
  return { date, minutes, endMinutes, ...(endDate !== date ? { endDate } : {}) };
}

const nextDay = (date: string): string => new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** The calendar date of a match of `DATE`; null when there is no such day. */
function dateOf(m: RegExpMatchArray): string | null {
  const month = Number(m[1]);
  const day = Number(m[2]);
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The times written in `text`, minutes after midnight (24:00 is 1440); null when one of them is no time of day. */
function timesIn(text: string): number[] | null {
  const times: number[] = [];
  for (const t of text.matchAll(TIME)) {
    let h = Number(t[1] ?? t[4]);
    const min = Number(t[2] ?? 0);
    const half = (t[3] ?? t[5])?.toLowerCase();
    if (half) {
      // 13-23 with am/pm, or 0: a 24-hour time; an hour alone must be 1-12
      const clock24 = t[1] !== undefined && (h === 0 || (h >= 13 && h <= 23));
      if (!clock24 && (h < 1 || h > 12)) return null;
      if (!clock24) h = (h % 12) + (half === 'p' ? 12 : 0);
    }
    if (h > 24 || (h === 24 && min > 0) || min > 59) return null;
    times.push(h * 60 + min);
  }
  if (!times.length) {
    for (const t of text.matchAll(TIME4)) {
      for (const [h, min] of [[t[1], t[2]], [t[3], t[4]]]) if (h !== undefined && Number(h) * 60 + Number(min) <= 1440) times.push(Number(h) * 60 + Number(min));
    }
  }
  return times;
}

/** The IANA zone for a US state code; undefined for an unknown one (the caller then uses the device's zone). */
export const zoneForState = (state: string | null | undefined): string | undefined => (state ? STATE_ZONES[state.toUpperCase()] : undefined);

/** The zone of a stop: from its pin on the map (some states have two zones), else from its state. */
export function stopZone(stop: Stop | null | undefined): string | undefined {
  const at = pinOf(stop)?.at;
  return (at && zoneAt(at[0], at[1])) ?? zoneForState(placeOf(stop)?.state);
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string | undefined): Intl.DateTimeFormat {
  const key = zone ?? '';
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatters.set(key, f);
  }
  return f;
}

/** Offset of `zone` from UTC at instant `t`, in ms (local wall clock minus UTC). */
function offsetAt(t: number, zone: string | undefined): number {
  const v: Record<string, number> = {};
  for (const p of formatter(zone).formatToParts(new Date(t))) if (p.type !== 'literal') v[p.type] = Number(p.value);
  const wall = Date.UTC(v.year!, v.month! - 1, v.day!, v.hour!, v.minute!, v.second!);
  return wall - Math.floor(t / 1000) * 1000;
}

/** Local wall time in `zone` → epoch ms. Two passes so a time on a daylight-saving change day lands on the right offset. */
export function wallToEpoch(date: string, minutes: number, zone: string | undefined): number {
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, mo - 1, d, Math.floor(minutes / 60), minutes % 60);
  const first = guess - offsetAt(guess, zone);
  return guess - offsetAt(first, zone);
}

/**
 * When a stop starts ('start': its first time, else 00:00) or ends ('end': its last time, else 23:59), in the stop's own
 * time zone (`stopZone`). Null when the stop has no readable date.
 */
export function stopInstant(stop: Stop | null | undefined, edge: 'start' | 'end'): number | null {
  const w = parseStopWhen(stop?.when);
  if (!w) return null;
  const minutes = edge === 'start' ? (w.minutes ?? 0) : (w.endMinutes ?? LOADS_UI.dateOnlyEndMinutes);
  return wallToEpoch(edge === 'start' ? w.date : w.endDate ?? w.date, minutes, stopZone(stop));
}

/** A moment on the clock of the destination ("Jan 1, 1:00 PM EST"); the device's clock when its zone is unknown. */
export function destinationTime(ts: number, destination?: Stop | null): string {
  const timeZone = stopZone(destination);
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(ts);
  return timeZone ? time : time + ' (device time)';
}
