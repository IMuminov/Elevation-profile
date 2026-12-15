// Small start-up pieces of the shell, kept out of main.ts: lazy page handles and the Telegram login link.
import { toast } from '../ui/toast';
import type { PageHandle } from './shell';
import { tabFromUrl, urlForTab } from './tabs';

interface Page { open(): void; close(): void }

/** A page that is a lazy chunk: loaded on first show, then only opened and closed; a failed load toasts and retries. */
export function lazyPage(what: string, load: () => Promise<Page>): PageHandle {
  let app: Promise<Page> | null = null;
  let wanted = false;
  return {
    show() {
      wanted = true;
      app ??= load();
      app.then((a) => { if (wanted) a.open(); }, () => { app = null; toast(`${what} could not load`, { type: 'error' }); });
    },
    hide() {
      wanted = false;
      void app?.then((a) => a.close(), () => undefined);
    },
  };
}

/**
 * Opened from the bot's 🌐 Open Finance button in Telegram (?finance=1, with Telegram's signed login after "#"):
 * keep the login on this device and clean the address bar; the shell opens Money (where the loads are).
 */
export function takeTelegramLogin(): void {
  if (!/[?&]finance=1\b/.test(location.search) && !location.hash.includes('tgWebAppData=')) return;
  void import('../loads/auth').then((a) => {
    const auth = a.fromLocation(location.hash);
    if (auth && a.takeLinkLogin(a.loadAuth(), auth)) a.saveAuth(auth);
    // drop the login (`finance=1`, Telegram's data after "#") but keep the page it opened, so a reload stays on Money
    history.replaceState(null, '', urlForTab(tabFromUrl(location.href), `${location.pathname}${location.search}`));
  });
}
