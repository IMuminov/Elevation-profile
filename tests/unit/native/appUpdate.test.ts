import { describe, expect, it, vi } from 'vitest';
import { needsUpdate, parseRelease, shouldCheck, updateRequest } from '../../../src/native/appUpdate';
import { versionSubtitle } from '../../../src/settings-page/nativeGroup';
import { NATIVE_APP } from '../../../src/config';

vi.mock('../../../src/ui/toast', () => ({ toast: () => undefined }));

const SHA = 'ab'.repeat(32);
const rec = { versionCode: 144, versionName: '0.5.44', sha256: SHA, size: 1000 };

describe('needsUpdate', () => {
  it('only a strictly newer build', () => {
    expect(needsUpdate(141, { versionCode: 144 })).toBe(true);
    expect(needsUpdate(141, { versionCode: 141 })).toBe(false);
    expect(needsUpdate(141, { versionCode: 140 })).toBe(false);
    expect(needsUpdate(141, null)).toBe(false);
  });
});

describe('shouldCheck', () => {
  const H = NATIVE_APP.updateCheckEveryMs;
  it('never checked, or long enough ago; a clock that went back checks again', () => {
    expect(shouldCheck(null, 1_000)).toBe(true);
    expect(shouldCheck(10_000, 10_000 + H - 1)).toBe(false);
    expect(shouldCheck(10_000, 10_000 + H)).toBe(true);
    expect(shouldCheck(10_000, 5_000)).toBe(true);
    expect(H).toBe(6 * 3_600_000);
  });
});

describe('parseRelease', () => {
  it('reads the bot\'s record and refuses anything else', () => {
    expect(parseRelease({ ...rec, at: 1 })).toEqual(rec);
    expect(parseRelease({ ...rec, size: undefined })).toEqual({ ...rec, size: 0 });
    for (const bad of [null, 'x', {}, { ...rec, versionCode: 100 }, { ...rec, versionCode: 144.5 }, { ...rec, versionCode: '144' },
      { ...rec, sha256: SHA.toUpperCase() }, { ...rec, sha256: 'ab' }, { ...rec, versionName: 'a b' }, { ...rec, versionName: '' }]) {
      expect(parseRelease(bad)).toBeNull();
    }
  });
});

describe('updateRequest', () => {
  it('the bot\'s apk address, the login header, the hash and the version', () => {
    expect(updateRequest(rec, { kind: 'dev', value: 'TOKEN' })).toEqual({
      url: 'https://load-board-bot.imuminov1-618.workers.dev/api/app/apk/144', authorization: 'dev TOKEN', sha256: SHA, versionCode: 144,
    });
  });
});

describe('versionSubtitle', () => {
  it('says whether a newer build is waiting', () => {
    expect(versionSubtitle('0.5.41', null, false)).toBe('0.5.41');
    expect(versionSubtitle('0.5.41', { installed: 141, latest: rec, newer: true }, false)).toBe('0.5.41 · 0.5.44 is ready');
    expect(versionSubtitle('0.5.41', { installed: 141, latest: null, newer: false }, false)).toBe('0.5.41 · up to date');
    expect(versionSubtitle('0.5.41', null, true)).toBe('Downloading…');
  });
});
