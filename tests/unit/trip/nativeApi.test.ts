// Recorded days read over the app's bridge (a fake port answering with the shipped fixtures: made-up data).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBotDay } from '../../../src/trip/botApi';
import { fetchNativeDay, fetchNativeDays, type NativeTripPort } from '../../../src/trip/nativeApi';

const fx = (n: string): unknown => JSON.parse(readFileSync(`tests/fixtures/trip/${n}`, 'utf8')) as unknown;
const DAYS = fx('native-days.json');
const DAY = fx('native-day.json') as { info: Record<string, unknown>; batches: Record<string, unknown>[] };

const port = (answers: Record<string, unknown>) => {
  const asked: { method: string; params?: Record<string, unknown>; timeoutMs?: number }[] = [];
  const p: NativeTripPort = { async call<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number) { asked.push({ method, params, timeoutMs }); return answers[method] as T; } };
  return { p, asked };
};

afterEach(() => vi.unstubAllGlobals());

describe('fetchNativeDays', () => {
  it('asks trip.days for the zone and returns the days marked as read from the phone', async () => {
    const { p, asked } = port({ 'trip.days': DAYS });
    const days = await fetchNativeDays('America/Chicago', undefined, p);
    expect(asked).toEqual([{ method: 'trip.days', params: { tz: 'America/Chicago' }, timeoutMs: 60_000 }]);
    expect(days.map((d) => [d.date, d.device, d.points, d.source])).toEqual([['2026-12-10', 'test-device-made-up', 10, 'phone'], ['2026-12-09', 'test-device-made-up', 0, 'phone']]);
  });
  it('is not answered after an abort', async () => {
    const c = new AbortController();
    c.abort();
    await expect(fetchNativeDays('UTC', c.signal, port({}).p)).rejects.toThrow();
  });
});

describe('fetchNativeDay', () => {
  it('equals the same rows read through the bot path', async () => {
    const { p, asked } = port({ 'trip.day': DAY });
    const fromPhone = await fetchNativeDay('2026-12-10', { tz: 'America/Chicago', port: p });
    expect(asked[0]).toEqual({ method: 'trip.day', params: { date: '2026-12-10', tz: 'America/Chicago' }, timeoutMs: 60_000 });

    // the bot answers the same window and the same batches as stored objects
    const keys = DAY.batches.map((_, i) => `trip/b${i + 1}.json`);
    vi.stubGlobal('fetch', async (url: string) => {
      const u = new URL(url);
      const body = u.pathname.endsWith('/object') ? DAY.batches[keys.indexOf(u.searchParams.get('key') ?? '')] : { ...DAY.info, objects: keys.map((key) => ({ key })) };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const fromBot = await fetchBotDay({ kind: 'tg', value: 'x' }, '2026-12-10', { tz: 'America/Chicago' });
    expect(fromPhone).toEqual(fromBot);
    expect(fromPhone.points).toHaveLength(10);
    expect(fromPhone.weather).toHaveLength(1);
    expect(fromPhone.source).toBe('bot'); // saved exactly as a bot day is
  });
  it('a day with no rows is an empty day', async () => {
    const info = { ...DAY.info, points: 0, motion: 0, events: 0, vibration: 0, weather: 0, distanceM: 0, firstTs: null, lastTs: null };
    const d = await fetchNativeDay('2026-12-10', { tz: 'UTC', port: port({ 'trip.day': { info, batches: [] } }).p });
    expect(d.points).toEqual([]);
  });
  it('an answer that is not a day is an error, not an empty day', async () => {
    await expect(fetchNativeDay('2026-12-10', { port: port({ 'trip.day': { info: DAY.info } }).p })).rejects.toThrow();
  });
});
