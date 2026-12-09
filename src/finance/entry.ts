// The Finance button. Finance data lives behind the owner-only hostname: here we either open the page (we are on that
// hostname) or send the owner there (we are on GitHub Pages, where no Finance API exists).
import { FINANCE } from '../config';
import { financeApi } from './api';

let available: Promise<boolean> | null = null;
export const financeAvailable = (): Promise<boolean> => (available ??= financeApi.available());

export function savedFinanceUrl(): string {
  try { return FINANCE.urlEnv || localStorage.getItem(FINANCE.urlStorageKey) || ''; } catch { return FINANCE.urlEnv; }
}

export function validFinanceUrl(text: string): string | null {
  try {
    const u = new URL(text.trim());
    return u.protocol === 'https:' ? u.origin : null;
  } catch { return null; }
}

/**
 * 'live': the Finance API is here (owner hostname). 'bot': this device is connected to the Telegram bot's data.
 * 'redirected': an owner address is saved, so it opened there. 'preview': nothing connected yet — sample data.
 * Never prompts.
 */
export async function resolveFinanceEntry(): Promise<'live' | 'bot' | 'redirected' | 'preview'> {
  if (await financeAvailable()) return 'live';
  const { loadBotConnection } = await import('./botSource');
  if (loadBotConnection()) return 'bot';
  const url = savedFinanceUrl();
  if (url) {
    window.open(url, '_blank', 'noopener');
    return 'redirected';
  }
  return 'preview';
}
