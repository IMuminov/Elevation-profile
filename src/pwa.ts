import { registerSW } from 'virtual:pwa-register';
import { h } from './ui/dom';
import { toast } from './ui/toast';

/** Register the service worker; when an update is waiting, show a toast with Reload and a way to dismiss it. */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const update = registerSW({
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
}
