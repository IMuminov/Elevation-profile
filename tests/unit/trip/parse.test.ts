import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { importFiles } from '../../../src/trip/importFiles';
import {
  exportFileName, mergeDayRows, parseBotDayObjects, parseBotDays, parseColumnar, parseCsvTable, readCsv, TripParseError, emptyRows,
} from '../../../src/trip/parse';
import { unzip, ZipError } from '../../../src/trip/zip';

const fx = (n: string): string => readFileSync(`tests/fixtures/trip/${n}`, 'utf8');
const bytes = (n: string): Uint8Array => new Uint8Array(readFileSync(`tests/fixtures/trip/${n}`));
const json = (n: string): unknown => JSON.parse(fx(n)) as unknown;

describe('readCsv', () => {
  it('reads quoted fields, doubled quotes, CRLF, a BOM and a missing final newline', () => {
    expect(readCsv('﻿a,b\r\n1,"x, ""y"""\r\n\r\n2,')).toEqual([['a', 'b'], ['1', 'x, "y"'], ['2', '']]);
    expect(readCsv('a\n"multi\nline"\n')).toEqual([['a'], ['multi\nline']]);
  });
});

describe('the phone’s CSV exports', () => {
  it('points: numbers, empty → null, sorted', () => {
    const p = parseCsvTable('points', fx('trip-2026-12-10-points.csv'));
    expect(p).toHaveLength(368);
    expect(p[0]).toEqual({ ts: 1796914800000, lng: -101.95, lat: 35.19, altM: 1100.5, speedMps: 0, bearingDeg: null, hAccM: 3.5, pressureHpa: 885.4 });
    expect(p.every((x, i) => i === 0 || x.ts > p[i - 1]!.ts)).toBe(true);
  });
  it('motion with and without the "handled" column (0.1.0 exports lack it)', () => {
    const m = parseCsvTable('motion', fx('trip-2026-12-10-motion.csv'));
    expect(m[0]).toMatchObject({ n: 50, vertStd: 0.2, handled: false });
    const old = parseCsvTable('motion', fx('old-motion.csv'));
    expect(old).toHaveLength(3);
    expect(old[0]!.handled).toBeNull();
  });
  it('events keep quoted free text; vibration reads its bands', () => {
    expect(parseCsvTable('events', fx('trip-2026-12-10-events.csv')).map((e) => [e.type, e.detail])).toEqual([['engine_label', 'on'], ['manual', 'ON'], ['note', 'has, a "comma"']]);
    expect(parseCsvTable('vibration', fx('trip-2026-12-10-vibration.csv'))[0]).toMatchObject({ rateHz: 199.6, bandHigh: 0.09, peakHz: 31.5 });
  });
  it('bad rows are skipped; a file without its key columns is refused', () => {
    const p = parseCsvTable('points', 'ts,lng,lat,speed_mps\n1000,-100,35,\nx,-100,35,1\n2000,-300,35,1\n3000,-100,35,2\n');
    expect(p.map((x) => x.ts)).toEqual([1000, 3000]);
    expect(() => parseCsvTable('points', 'ts,lat\n1,2\n')).toThrow(TripParseError);
  });
  it('file names: table and date', () => {
    expect(exportFileName('trip-2026-12-10-points.csv')).toEqual({ date: '2026-12-10', table: 'points' });
    expect(exportFileName('Download/trip-2026-01-02-VIBRATION.csv')).toEqual({ date: '2026-01-02', table: 'vibration' });
    expect(exportFileName('trip-2026-12-10.gpx')).toBeNull();
  });
});

describe('import', () => {
  it('the Share zip → one day with all four tables; the GPX inside is ignored', async () => {
    const r = await importFiles([{ name: 'trip-2026-12-10.zip', bytes: bytes('trip-2026-12-10.zip') }]);
    expect(r.skipped).toEqual([]);
    expect(r.days).toHaveLength(1);
    const d = r.days[0]!;
    expect([d.date, d.deviceId, d.source]).toEqual(['2026-12-10', 'file', 'file']);
    expect([d.points.length, d.motion.length, d.events.length, d.vibration.length]).toEqual([368, 368, 3, 1]);
  });
  it('loose CSVs picked twice are merged, not doubled; other files are named as skipped', async () => {
    const f = (n: string) => ({ name: n, bytes: bytes(n) });
    const r = await importFiles([f('trip-2026-12-10-points.csv'), f('trip-2026-12-10-points.csv'), f('trip-2026-12-10.gpx'), { name: 'notes.txt', bytes: new Uint8Array([65]) }]);
    expect(r.days[0]!.points).toHaveLength(368);
    expect(r.days[0]!.motion).toHaveLength(0);
    expect(r.skipped).toEqual(['notes.txt']);
    await expect(importFiles([{ name: 'notes.txt', bytes: new Uint8Array([65]) }])).rejects.toThrow(TripParseError);
  });
  it('a damaged zip is refused', async () => {
    const z = bytes('trip-2026-12-10.zip');
    await expect(unzip(z.subarray(0, 200))).rejects.toThrow(ZipError);
  });
});

describe('the bot', () => {
  it('day list', () => {
    const d = parseBotDays(json('bot-days.json'));
    expect(d.tz).toBe('America/Chicago');
    expect(d.days.map((x) => [x.date, x.points])).toEqual([['2026-12-10', 368], ['2026-12-09', 0]]);
    expect(parseBotDays({ days: [{ date: 'nope', device: 'x' }, { date: '2026-01-01', device: '' }] }).days).toEqual([]);
    expect(() => parseBotDays({})).toThrow(TripParseError);
  });
  it('raw day → the window and the objects in upload order', () => {
    const h = parseBotDayObjects(json('bot-day-raw.json'));
    expect(h.keys).toEqual(['trip/dev-1/2026-12-10/1-b1.json.gz', 'trip/dev-1/2026-12-10/2-b2.json.gz']);
    expect(h.to - h.from).toBe(86400e3);
  });
  it('both kinds of stored object (canonical, and the phone’s v1 upload with shuffled columns) read the same; merged = the export', () => {
    const a = parseColumnar(json('bot-object-1.json'));
    const b = parseColumnar(json('bot-object-2.json'));
    expect(b.points[0]).toMatchObject({ lng: expect.any(Number), lat: 35.19 });
    expect(b.vibration).toEqual([]);
    const h = parseBotDayObjects(json('bot-day-raw.json'));
    const m = mergeDayRows([a, b], h.from, h.to);
    // two points are in both objects: one copy each
    expect(m.points).toEqual(parseCsvTable('points', fx('trip-2026-12-10-points.csv')));
    expect(m.motion.map((x) => x.ts)).toEqual(parseCsvTable('motion', fx('trip-2026-12-10-motion.csv')).map((x) => x.ts));
    expect(() => parseColumnar({ points: [] })).toThrow(TripParseError);
  });
  it('merge: a later set wins; events are unique per ts + type; the window cuts', () => {
    const s = (ts: number, speed: number) => ({ ts, lng: 0, lat: 0, altM: null, speedMps: speed, bearingDeg: null, hAccM: null, pressureHpa: null });
    const a = { ...emptyRows(), points: [s(1, 1), s(2, 1)], events: [{ ts: 1, type: 'a', detail: 'x' }] };
    const b = { ...emptyRows(), points: [s(2, 9), s(3, 1)], events: [{ ts: 1, type: 'a', detail: 'y' }, { ts: 1, type: 'b', detail: '' }] };
    const m = mergeDayRows([a, b]);
    expect(m.points.map((p) => p.speedMps)).toEqual([1, 9, 1]);
    expect(m.events.map((e) => e.detail)).toEqual(['y', '']);
    expect(mergeDayRows([a, b], 2, 3).points.map((p) => p.ts)).toEqual([2]);
  });
});
