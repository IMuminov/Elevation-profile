import { describe, expect, it } from 'vitest';
import { LOADS } from '../../src/config';
import { backupDateLabel, backupFileName, makeBackup, readBackup, wantedKey } from '../../src/state/deviceBackup';

describe('settings backup', () => {
  it('wants ep: keys, never the login, caches or one-time flags', () => {
    expect(wantedKey('ep:truck:settings:v1')).toBe(true);
    expect(wantedKey('ep:theme')).toBe(true);
    expect(wantedKey('ep:trip-calibration')).toBe(true);
    expect(wantedKey('ep:settings:v1')).toBe(true);
    expect(wantedKey(LOADS.authStorageKey)).toBe(false);
    expect(wantedKey('ep:fx-usd-uzs:v1')).toBe(false);
    expect(wantedKey('ep:work:places:v2')).toBe(false);
    expect(wantedKey('ep:safety-ack')).toBe(false);
    expect(wantedKey('something-else')).toBe(false);
  });

  it('makes a file without the login and reads it back', () => {
    const store: Record<string, string> = { 'ep:theme': 'dark', 'ep:truck:settings:v1': '{"a":1}', [LOADS.authStorageKey]: '{"kind":"dev","value":"SECRET"}', 'other': 'x' };
    const b = makeBackup((k) => store[k] ?? null, Object.keys(store), new Date('2026-12-14T10:00:00Z'));
    const text = JSON.stringify(b);
    expect(text).not.toContain('SECRET');
    expect(Object.keys(b.items)).toEqual(['ep:theme', 'ep:truck:settings:v1']);
    const r = readBackup(text);
    expect(r).toEqual({ ok: true, items: { 'ep:theme': 'dark', 'ep:truck:settings:v1': '{"a":1}' }, madeAt: '2026-12-14T10:00:00.000Z' });
  });

  it('drops an unwanted key (the login) that a hand-made file carries', () => {
    const text = JSON.stringify({ format: 'elevation-device-backup', version: 1, madeAt: '2026-12-14T10:00:00Z', items: { [LOADS.authStorageKey]: 'x', 'ep:theme': 'light' } });
    const r = readBackup(text);
    expect(r.ok && Object.keys(r.items)).toEqual(['ep:theme']);
  });

  it('refuses bad files with a plain message', () => {
    const bad = (text: string) => { const r = readBackup(text); return r.ok ? '' : r.message; };
    expect(bad('not json')).toMatch(/not a settings file/);
    expect(bad('[]')).toMatch(/not a settings file/);
    expect(bad(JSON.stringify({ format: 'other', version: 1, items: {} }))).toMatch(/not a settings file from this app/);
    expect(bad(JSON.stringify({ format: 'elevation-device-backup', version: 2, items: {} }))).toMatch(/different version/);
    expect(bad(JSON.stringify({ format: 'elevation-device-backup', version: 1 }))).toMatch(/no settings/);
    expect(bad(JSON.stringify({ format: 'elevation-device-backup', version: 1, items: { 'ep:theme': 5 } }))).toMatch(/damaged/);
    expect(bad('x'.repeat(5 * 1024 * 1024 + 1))).toMatch(/too big/);
    const many = Object.fromEntries(Array.from({ length: 2001 }, (_, i) => [`ep:k${i}`, 'v']));
    expect(bad(JSON.stringify({ format: 'elevation-device-backup', version: 1, items: many }))).toMatch(/too many/);
  });

  it('labels the date and names the file', () => {
    expect(backupDateLabel('2026-12-14T10:00:00Z')).toBe('Dec 14, 2026');
    expect(backupDateLabel('')).toBe('');
    expect(backupFileName(new Date('2026-12-14T23:00:00Z'))).toBe('elevation-settings-2026-12-14.json');
  });
});
