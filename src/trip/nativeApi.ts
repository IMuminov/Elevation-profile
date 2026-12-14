// Recorded days read from the phone itself, inside the Android app (bridge methods `trip.days` / `trip.day`;
// elevation-android docs/PLAN.md §9). The answers have the bot's shapes, so the bot's parsers do the reading and a day
// from the phone equals the same day from the bot.
import { NATIVE_APP } from '../config';
import { call } from '../native/bridge';
import { deviceZone } from './botApi';
import { mergeDayRows, parseBotDayObjects, parseBotDays, parseColumnar, recordedDay, TripParseError, type BotDayInfo } from './parse';
import type { RecordedDay } from './types';

/** The part of the bridge used here (a fake in tests). */
export interface NativeTripPort { call<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number): Promise<T> }
const live: NativeTripPort = { call };

const checked = (signal?: AbortSignal): void => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };

/** The days the phone has recorded (uploaded or not), newest first. */
export async function fetchNativeDays(tz = deviceZone(), signal?: AbortSignal, port: NativeTripPort = live): Promise<BotDayInfo[]> {
  checked(signal);
  const body = await port.call<unknown>('trip.days', { tz }, NATIVE_APP.tripTimeoutMs);
  checked(signal);
  return parseBotDays(body).days.map((d) => ({ ...d, source: 'phone' as const }));
}

/** One local day from the phone, as a day saved exactly like a bot day. */
export async function fetchNativeDay(date: string, opts: { tz?: string; signal?: AbortSignal; port?: NativeTripPort } = {}): Promise<RecordedDay> {
  const tz = opts.tz ?? deviceZone();
  checked(opts.signal);
  const body = await (opts.port ?? live).call<unknown>('trip.day', { date, tz }, NATIVE_APP.tripTimeoutMs);
  checked(opts.signal);
  const batches = typeof body === 'object' && body !== null ? (body as { batches?: unknown }).batches : undefined;
  const info = typeof body === 'object' && body !== null ? (body as { info?: unknown }).info : undefined;
  if (!Array.isArray(batches)) throw new TripParseError('The app did not send the day.');
  const head = parseBotDayObjects(info);
  return recordedDay(head.date, head.device, 'bot', head.tz ?? tz, mergeDayRows(batches.map(parseColumnar), head.from, head.to));
}
