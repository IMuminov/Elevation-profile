import { afterEach, describe, expect, it, vi } from 'vitest';
import { claimDevice, LoadsError } from '../../../src/loads/api';
import { authHeader, authHow, loadAuth, saveAuth } from '../../../src/loads/auth';
import { cleanCode, deviceName, formatCode, isCompleteCode } from '../../../src/loads/code';

describe('login code helpers', () => {
  it('cleans to at most 12 digits and formats in groups of 4', () => {
    expect(cleanCode('12ab 34-56 7890 1234 99')).toBe('123456789012');
    expect(formatCode('1234')).toBe('1234');
    expect(formatCode('12345')).toBe('1234 5');
    expect(formatCode('1234 5678 99')).toBe('1234 5678 99');
    expect(formatCode('1234 5678 9012 34')).toBe('1234 5678 9012');
    expect(formatCode('')).toBe('');
    expect(isCompleteCode('1234 5678 9012')).toBe(true);
    expect(isCompleteCode('1234 5678')).toBe(true); // an older bot's 8-digit code
    expect(isCompleteCode('1234 567')).toBe(false);
    expect(isCompleteCode('1234 5678 901')).toBe(false);
  });
  it('names the device', () => {
    expect(deviceName('anything', true)).toBe('Phone app');
    expect(deviceName('Mozilla/5.0 (iPad; CPU OS 17_0)', false)).toBe('iPad');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', false)).toBe('iPhone');
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; Pixel 7)', false)).toBe('Android');
    expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', false)).toBe('Mac');
    expect(deviceName('Mozilla/5.0 (X11; Linux x86_64)', false)).toBe('Browser');
  });
});

describe('the device login kind', () => {
  it('is saved, read back and sent as "dev <token>"', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    saveAuth({ kind: 'dev', value: 'tok' });
    const a = loadAuth()!;
    expect(a).toEqual({ kind: 'dev', value: 'tok' });
    expect(authHeader(a)).toBe('dev tok');
    expect(authHow(a)).toBe('with a code');
    expect(authHow({ kind: 'tg', value: 'x' })).toBe('with Telegram');
    store.set('ep:loads-auth', JSON.stringify({ kind: 'zzz', value: 'x' }));
    expect(loadAuth()).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe('claimDevice', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })));

  it('returns the token as a dev login, and sends no Authorization header', async () => {
    answer(200, { token: 'T'.repeat(43), name: 'Phone app' });
    const a = await claimDevice('12345678', 'Phone app');
    expect(a).toEqual({ kind: 'dev', value: 'T'.repeat(43) });
    const [url, init] = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]!;
    expect(url).toMatch(/\/api\/device\/claim$/);
    expect(JSON.parse(String(init.body))).toEqual({ code: '12345678', name: 'Phone app' });
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
  });
  it('shows the bot message for a 401 (as an "other" error, not a login prompt)', async () => {
    answer(401, { error: 'code', message: 'That code is not right.' });
    await expect(claimDevice('12345678', 'x')).rejects.toMatchObject({ kind: 'other', message: 'That code is not right.' });
  });
  it('a 400 shows the bot message too', async () => {
    answer(400, { error: 'bad_request', message: 'Type the 8-digit code.' });
    await expect(claimDevice('1', 'x')).rejects.toMatchObject({ kind: 'other', message: 'Type the 8-digit code.' });
  });
  it('a 404 says the bot is older', async () => {
    answer(404, { error: 'not_found' });
    await expect(claimDevice('12345678', 'x')).rejects.toMatchObject({ message: 'This needs a newer bot. Use the Telegram button for now.' });
  });
  it('a network failure is a plain message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    const e = await claimDevice('12345678', 'x').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(LoadsError);
    expect((e as Error).message).toMatch(/Could not reach the bot/);
  });
});
