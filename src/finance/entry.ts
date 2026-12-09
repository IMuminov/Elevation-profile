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
 * 'page': the real Finance page (we are on the owner hostname). 'redirected': an owner address is configured, so it opened
 * there. 'preview': the public site with no address — the page opens on clearly labelled sample data. Never prompts.
 */
export async function resolveFinanceEntry(): Promise<'page' | 'redirected' | 'preview'> {
  if (await financeAvailable()) return 'page';
  const url = savedFinanceUrl();
  if (url) {
    window.open(url, '_blank', 'noopener');
    return 'redirected';
  }
  return 'preview';
}
