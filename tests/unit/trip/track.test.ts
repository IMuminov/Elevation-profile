import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchBotDay, fetchBotDays, TripBotError } from '../../../src/trip/botApi';
import { dateLabel, dayRows, detailLabel, whereLabel } from '../../../src/trip/dayList';
import { parseCsvTable } from '../../../src/trip/parse';
import { trackBounds, trackDistanceM, trackFeatures } from '../../../src/trip/track';
import { memoryDayDb, TripStore } from '../../../src/trip/tripStore';
import type { RecordedDay, TrackPoint } from '../../../src/trip/types';

const fx = (n: string): string => readFileSync(`tests/fixtures/trip/${n}`, 'utf8');
const points = parseCsvTable('points', fx('trip-2026-12-10-points.csv'));
const pt = (ts: number, lng: number, speedMps: number | null = 20, hAccM: number | null = 4): TrackPoint =>
  ({ ts, lng, lat: 35, altM: null, speedMps, bearingDeg: null, hAccM, pressureHpa: null });
const day = (date: string, deviceId = 'file', p: TrackPoint[] = points): RecordedDay =>
  ({ date, deviceId, source: 'file', tz: null, points: p, motion: [], events: [], vibration: [] });

describe('track', () => {
  it('distance: the fixture drive (≈ 10 km), ignoring a poor fix, gaps and GPS jumps', () => {
    const d = trackDistanceM(points);
    expect(d).toBeGreaterThan(9500);
    expect(d).toBeLessThan(11000);
    const step = 0.0002; // ≈ 18 m at 35° N
    expect(trackDistanceM([pt(0, 0), pt(1000, step), pt(2000, step * 2, 20, 80), pt(3000, step * 3), pt(4000, 1), pt(4000 + 10 * 60e3, step * 4)])).toBeCloseTo(3 * 18.2, 0);
    // one jumping fix between two good ones: the distance between the good ones still counts
    expect(trackDistanceM([pt(0, 0), pt(1000, 1), pt(2000, step)])).toBeCloseTo(18.2, 0);
  });
  it('features: pieces by speed bucket that join end to end; a gap starts a new piece; mph from GPS speed', () => {
    const f = trackFeatures([pt(0, 0, 0), pt(1000, 0.0001, 0.2), pt(2000, 0.0002, 31), pt(3000, 0.0003, 31.2), pt(3000 + 10 * 60e3, 0.0004, 31), pt(3001 + 10 * 60e3, 0.0004, 31)]);
    expect(f.features.map((x) => x.properties.mph)).toEqual([0.2, 69.6, 69.3]);
    const [a, b] = f.features;
    expect(b!.geometry.coordinates[0]).toEqual(a!.geometry.coordinates.at(-1));
    const all = trackFeatures(points).features;
    expect(Math.max(...all.map((x) => x.properties.mph))).toBeGreaterThan(65);
    expect(all.length).toBeLessThan(40);
  });
  it('speed from the step when the phone gave none; bounds skip poor fixes', () => {
    const f = trackFeatures([pt(0, 0, null), pt(1000, 0.0003, null), pt(2000, 0.0006, null)]);
    expect(f.features[0]!.properties.mph).toBeGreaterThan(50);
    expect(trackBounds([pt(0, -100), pt(1, -99, 20, 500), pt(2, -101)])).toEqual([-101, 35, -100, 35]);
    expect(trackBounds([])).toBeNull();
  });
});

describe('store and list', () => {
  it('saves days with summaries, lists newest first, replaces the same day, removes', async () => {
    const s = new TripStore(memoryDayDb(), () => 5);
    let changes = 0;
    s.subscribe(() => changes++);
    await s.save([day('2026-12-09', 'file', points.slice(0, 10)), day('2026-12-10')]);
    await s.save([day('2026-12-10')]);
    const l = await s.list();
    expect(l.map((x) => [x.date, x.points, x.savedAt])).toEqual([['2026-12-10', 368, 5], ['2026-12-09', 10, 5]]);
    expect(l[0]!.key).toBe('trip:day:file:2026-12-10');
    expect((await s.get('file', '2026-12-10'))?.points).toHaveLength(368);
    await s.remove(l[1]!.key);
    expect(await s.list()).toHaveLength(1);
    expect(changes).toBe(3);
  });
  it('rows: local and bot days joined by device + date; the bot counts as newer when it has more rows', async () => {
    const s = new TripStore(memoryDayDb());
    const [sum] = await s.save([{ ...day('2026-12-10', 'dev-1'), source: 'bot' }]);
    const bot = (date: string, n: number) => ({ date, device: 'dev-1', points: n, motion: 0, events: 0, vibration: 0, weather: 0, distanceM: 1609.344 * 12.4, firstTs: 0, lastTs: 3.6e6 * 2.5 });
    let rows = dayRows([sum!], [bot('2026-12-10', 368), bot('2026-12-11', 50)]);
    expect(rows.map((r) => [r.date, !!r.local, !!r.bot, r.botNewer])).toEqual([['2026-12-11', false, true, true], ['2026-12-10', true, true, false]]);
    expect(whereLabel(rows[1]!)).toBe('Saved here · on the bot');
    rows = dayRows([sum!], [bot('2026-12-10', 400)]);
    expect(rows[0]!.botNewer).toBe(true);
    expect(detailLabel(rows[0]!)).toBe('12 mi · 2.5 h recorded · 400 GPS fixes');
    expect(dateLabel('2026-12-10')).toBe('Thu, Dec 10');
  });
});

describe('bot client', () => {
  afterEach(() => vi.unstubAllGlobals());
  const auth = { kind: 'tg' as const, value: 'abc' };
  it('reads the day list, then a day as stored objects merged on the page', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      seen.push(url);
      const u = new URL(url);
      const body = u.pathname.endsWith('/days') ? fx('bot-days.json')
        : u.pathname.endsWith('/object') ? fx(u.searchParams.get('key')!.includes('b1') ? 'bot-object-1.json' : 'bot-object-2.json')
          : fx('bot-day-raw.json');
      return new Response(body, { status: 200 });
    }));
    expect((await fetchBotDays(auth, 'America/Chicago')).length).toBe(2);
    const d = await fetchBotDay(auth, '2026-12-10', { tz: 'America/Chicago' });
    expect([d.deviceId, d.source, d.tz, d.points.length, d.motion.length, d.events.length]).toEqual(['dev-1', 'bot', 'America/Chicago', 368, 368, 3]);
    expect(seen[1]).toContain('/day/2026-12-10?tz=America%2FChicago&raw=1');
    expect(seen.filter((s) => s.includes('/object?key=')).length).toBe(2);
  });
  it('401 asks to log in again; 503 says the storage is not set up', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(fetchBotDays(auth)).rejects.toMatchObject({ kind: 'login' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"Trip storage is not set up"}', { status: 503 })));
    const e = await fetchBotDays(auth).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TripBotError);
    expect(e).toMatchObject({ kind: 'setup', message: 'Trip storage is not set up' });
  });
});
