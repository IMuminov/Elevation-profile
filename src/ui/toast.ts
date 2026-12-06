import { h } from './dom';

export type ToastType = 'info' | 'error' | 'success';

let container: HTMLElement | null = null;

function getContainer(): HTMLElement {
  if (!container || !container.isConnected) {
    container = h('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(container);
  }
  return container;
}

export function toast(message: string, opts: { type?: ToastType; timeoutMs?: number } = {}): HTMLElement {
  const { type = 'info', timeoutMs = 4000 } = opts;
  const el = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  getContainer().append(el);
  if (timeoutMs > 0) setTimeout(() => el.remove(), timeoutMs);
  return el;
}
