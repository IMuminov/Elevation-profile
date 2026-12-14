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

export interface ToastAction { label: string; onClick(): void }

export function toast(message: string, opts: { type?: ToastType; timeoutMs?: number; action?: ToastAction } = {}): HTMLElement {
  const { type = 'info', timeoutMs = 4000, action } = opts;
  const el = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  if (action) {
    const b = h('button', { type: 'button', class: 'toast-action', onclick: () => { action.onClick(); el.remove(); } }, action.label);
    el.append(' ', b);
  }
  getContainer().append(el);
  if (timeoutMs > 0) setTimeout(() => el.remove(), timeoutMs);
  return el;
}
