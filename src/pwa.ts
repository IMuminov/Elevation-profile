import { registerSW } from 'virtual:pwa-register';
import { h } from './ui/dom';
import { toast } from './ui/toast';

/** Register the service worker; when an update is waiting, show a toast with a Reload button. */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const update = registerSW({
    onNeedRefresh() {
      const el = toast('Update available — ', { timeoutMs: 0 });
      el.append(h('button', { type: 'button', class: 'rp-btn', onclick: () => void update(true) }, 'Reload'));
    },
  });
}
