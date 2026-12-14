// The login saved on this device: Telegram's signed login ('tg', 'tma') or a device token from a code the bot gave ('dev').
// The Telegram login: Telegram signs it and the bot's Worker checks the signature, so it is not a
// password: it only says "this is Telegram user N", and only the bot's owner gets the loads.
import { LOADS } from '../config';

export interface LoadsAuth { kind: 'tg' | 'tma' | 'dev'; value: string }

export function loadAuth(): LoadsAuth | null {
  try {
    const v = JSON.parse(localStorage.getItem(LOADS.authStorageKey) ?? 'null') as Partial<LoadsAuth> | null;
    return v && (v.kind === 'tg' || v.kind === 'tma' || v.kind === 'dev') && typeof v.value === 'string' && v.value ? { kind: v.kind, value: v.value } : null;
  } catch { return null; }
}
export function saveAuth(a: LoadsAuth | null): void {
  try { if (a) localStorage.setItem(LOADS.authStorageKey, JSON.stringify(a)); else localStorage.removeItem(LOADS.authStorageKey); } catch { /* storage unavailable */ }
}

const b64url = (text: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** What the "Log in with Telegram" button returns (id, first_name, …, auth_date, hash), passed on unchanged. */
export function fromWidget(user: Record<string, unknown>): LoadsAuth | null {
  return typeof user.hash === 'string' && user.id != null ? { kind: 'tg', value: b64url(JSON.stringify(user)) } : null;
}

/** Opened from the bot's 🌐 Open Finance button: Telegram adds #tgWebAppData=<signed data> to the address. */
export function fromLocation(hash: string): LoadsAuth | null {
  const data = new URLSearchParams(hash.replace(/^#/, '')).get('tgWebAppData');
  return data && /(^|&)hash=/.test(data) && /(^|&)user=/.test(data) ? { kind: 'tma', value: data } : null;
}

export const authHeader = (a: LoadsAuth): string => `${a.kind} ${a.value}`;

/** How this device is logged in, in words for the Account row. */
export const authHow = (a: LoadsAuth): string => (a.kind === 'dev' ? 'with a code' : 'with Telegram');
