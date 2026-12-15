import { describe, expect, it } from 'vitest';
import { fromWidget, takeLinkLogin, telegramUserId, type LoadsAuth } from '../../../src/loads/auth';

const tma = (id: number): LoadsAuth => ({ kind: 'tma', value: `user=${encodeURIComponent(JSON.stringify({ id, first_name: 'Made-up' }))}&auth_date=1&hash=abc` });
const tg = (id: number): LoadsAuth => fromWidget({ id, first_name: 'Made-up', auth_date: 1, hash: 'abc' }) as LoadsAuth;
const dev: LoadsAuth = { kind: 'dev', value: 'A'.repeat(43) };

describe('a login from a link', () => {
  it('reads the Telegram user id of tg and tma logins', () => {
    expect(telegramUserId(tma(42))).toBe('42');
    expect(telegramUserId(tg(42))).toBe('42');
    expect(telegramUserId(dev)).toBeNull();
    expect(telegramUserId({ kind: 'tma', value: 'user=%7Bbroken' })).toBeNull();
    expect(telegramUserId({ kind: 'tg', value: '!!!' })).toBeNull();
  });

  it('is kept when nothing is saved or it is the same account; never replaces another account or a code login', () => {
    expect(takeLinkLogin(null, tma(42))).toBe(true);
    expect(takeLinkLogin(tma(42), tma(42))).toBe(true);
    expect(takeLinkLogin(tg(42), tma(42))).toBe(true);
    expect(takeLinkLogin(tma(42), tma(7))).toBe(false);
    expect(takeLinkLogin(tg(42), tma(7))).toBe(false);
    expect(takeLinkLogin(dev, tma(42))).toBe(false);
  });
});
