import { registerSW } from 'virtual:pwa-register';
import { PULL_REFRESH } from './config';
import { h } from './ui/dom';
import { toast } from './ui/toast';

let reg: ServiceWorkerRegistration | undefined;
let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null;

/**
 * Pull to refresh: asks the server for a newer version of the app; if there is one, waits for it to be ready and
 * reloads into it (the person pulled to see the latest). Resolves true when it is reloading, false when up to date.
 */
export async function updateWebApp(): Promise<boolean> {
  if (!reg || !applyUpdate) return false;
  try { await reg.update(); } catch { return false; } // offline: nothing to compare with
  const until = Date.now() + PULL_REFRESH.updateWaitMs;
  while (!reg.waiting && reg.installing && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
  if (!reg.waiting) return false;
  void applyUpdate(true);
  return true;
}

/** Register the service worker; when an update is waiting, show a toast with Reload and a way to dismiss it. */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const update = registerSW({
    onRegisteredSW(_url, r) { reg = r; },
    onNeedRefresh() {
      document.querySelector('.toast-app-update')?.remove(); // the website's reload wins over the app's update notice
      if (document.querySelector('.toast-update')) return; // one is enough
      const el = toast('', { timeoutMs: 0 });
      el.classList.add('toast-update');
      el.replaceChildren(
        h('span', { class: 'toast-text' }, 'A new version is ready'),
        h('button', { type: 'button', class: 'toast-action', onclick: () => void update(true) }, 'Reload'),
        h('button', { type: 'button', class: 'toast-close', 'aria-label': 'Not now', onclick: () => el.remove() }, '×'),
      );
    },
  });
  applyUpdate = update;
}
