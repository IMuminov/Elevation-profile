// The Finance button. Finance data lives behind the owner-only hostname: here we either open the page (we are on that
// hostname) or send the owner there (we are on GitHub Pages, where no Finance API exists).
import { FINANCE } from '../config';
import { toast } from '../ui/toast';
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

/** Returns 'page' when the in-app page can open, otherwise handles the redirect and returns 'redirected' | 'cancelled'. */
export async function resolveFinanceEntry(): Promise<'page' | 'redirected' | 'cancelled'> {
  if (await financeAvailable()) return 'page';
  let url = savedFinanceUrl();
  if (!url) {
    const typed = window.prompt('Finance runs on your private owner address, not on this public site.\nEnter it once (for example https://finance.example.com):');
    if (!typed) return 'cancelled';
    const ok = validFinanceUrl(typed);
    if (!ok) { toast('That is not a valid https address', { type: 'error' }); return 'cancelled'; }
    try { localStorage.setItem(FINANCE.urlStorageKey, ok); } catch { /* storage unavailable: it will ask again next time */ }
    url = ok;
  }
  window.open(url, '_blank', 'noopener');
  return 'redirected';
}
