// The data export (src/export/, src/util/zipWrite.ts). Everything is made up.
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportFiles, plain, type ExportSources } from '../../../src/export/exportData';
import { exportName } from '../../../src/export/names';
import { unzip } from '../../../src/trip/zip';
import { buildZip, crc32, splitParts, zipEntry } from '../../../src/util/zipWrite';

const deflate = async (b: Uint8Array) => new Uint8Array(deflateRawSync(b));
const inflate = async (b: Uint8Array) => new Uint8Array(inflateRawSync(b));
const text = (b: Uint8Array | undefined) => new TextDecoder().decode(b);

describe('zipWrite', () => {
  it('crc32 of a known string', () => {
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });
  it('reads back with the app\'s own unzip, stored and deflated', async () => {
    const big = new TextEncoder().encode('test '.repeat(5000));
    const entries = [await zipEntry('a/small.txt', new TextEncoder().encode('hi'), deflate), await zipEntry('b/big.json', big, deflate), await zipEntry('c/ü.txt', new Uint8Array([1, 2, 3]), null)];
    expect(entries.map((e) => e.method)).toEqual([0, 8, 0]);
    const files = await unzip(buildZip(entries), () => true, inflate);
    expect(text(files.get('a/small.txt'))).toBe('hi');
    expect(files.get('b/big.json')).toEqual(big);
    expect([...files.get('c/ü.txt')!]).toEqual([1, 2, 3]);
  });
  it('cut into parts under the limit, every file in one part', async () => {
    const e = await Promise.all([1, 2, 3, 4].map((i) => zipEntry(`f${i}`, new Uint8Array(1000).fill(i), null)));
    const parts = splitParts(e, 2300);
    expect(parts.map((p) => p.map((x) => x.name))).toEqual([['f1', 'f2'], ['f3', 'f4']]);
    for (const p of parts) expect(buildZip(p).length).toBeLessThanOrEqual(2300);
    expect(splitParts(e, Infinity)).toHaveLength(1);
  });
});

describe('exportFiles', () => {
  const src = (over: Partial<ExportSources> = {}): ExportSources => {
    const ls: Record<string, string> = {
      'ep:loads-auth': '{"kind":"tg","value":"SECRET-LOGIN"}',
      'ep:settings:v1': '{"orsApiKey":"SECRET-KEY","theme":"dark"}',
      'ep:theme': 'dark',
    };
    return {
      now: new Date('2026-12-16T18:05:00Z'),
      storage: { keys: () => Object.keys(ls), get: (k) => ls[k] ?? null },
      databases: async () => [
        { db: 'ep-trip', store: 'facts', records: [{ key: 'facts:P1:2026-12-01', value: { samples: [1, 2], bytes: new Uint8Array([7]) } }] },
        { db: 'ep-trip', store: 'days', records: [1, 2].map((i) => ({ key: `trip:day:P1:2026-12-0${i}`, value: { points: 'x'.repeat(1_200_000) } })) },
      ],
      bot: async () => ({ loads: [{ id: 'TEST-1' }], work: { edits: {}, seen: {} } }),
      work: async () => ({ trips: [{ id: 'TEST-1' }], seen: new Map([['TEST-1', { settled: true }]]) }),
      appVersion: 'test',
      ...over,
    };
  };

  it('holds every part, never the login or a key', async () => {
    const files = await exportFiles(src());
    const names = files.map((f) => f.name);
    expect(names.slice(0, 2)).toEqual(['README.md', 'manifest.json']);
    expect(names).toContain('device/local-storage.json');
    expect(names).toContain('device/indexeddb/ep-trip/facts.json');
    expect(names).toContain('device/indexeddb/ep-trip/days/0001-trip_day_P1_2026-12-01.json'); // big: one file a record
    expect(names).toContain('bot/loads-api.json');
    expect(names).toContain('derived/work-model.json');
    const all = files.map((f) => text(f.bytes)).join('\n');
    expect(all).not.toContain('SECRET');
    const local = JSON.parse(text(files.find((f) => f.name === 'device/local-storage.json')!.bytes)) as Record<string, unknown>;
    expect(local).toEqual({ 'ep:settings:v1': { orsApiKey: '(removed)', theme: 'dark' }, 'ep:theme': 'dark' });
    const facts = JSON.parse(text(files.find((f) => f.name === 'device/indexeddb/ep-trip/facts.json')!.bytes)) as { value: { bytes: unknown } }[];
    expect(facts[0]!.value.bytes).toEqual({ base64: 'Bw==' });
    expect(JSON.parse(text(files.find((f) => f.name === 'derived/work-model.json')!.bytes))).toEqual({ trips: [{ id: 'TEST-1' }], seen: { 'TEST-1': { settled: true } } });
  });

  it('says so when the bot or the model is not there', async () => {
    const files = await exportFiles(src({ bot: async () => null, work: async () => { throw new Error('x'); } }));
    expect(files.map((f) => f.name)).not.toContain('bot/loads-api.json');
    expect(text(files[0]!.bytes)).toContain('The bot could not be read');
    expect(JSON.parse(text(files[1]!.bytes)).notes).toHaveLength(2);
  });

  it('plain copies of tokens are removed at any depth; names of the zip', async () => {
    expect(await plain({ a: { deviceToken: 'x', tokenCount: 3 } })).toEqual({ a: { deviceToken: '(removed)', tokenCount: 3 } });
    expect(exportName(new Date(2026, 11, 16, 8, 5), 1, 1)).toBe('elevation-data-2026-12-16-0805.zip');
    expect(exportName(new Date(2026, 11, 16, 8, 5), 2, 3)).toBe('elevation-data-2026-12-16-0805-part2-of-3.zip');
  });
});
