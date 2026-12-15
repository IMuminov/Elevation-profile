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
  // the same message already on screen (no button): shown once, kept a little longer, never stacked
  const same = action ? undefined : [...getContainer().children].find((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains(`toast-${type}`) && c.textContent === message);
  if (same) {
    clearTimeout(Number(same.dataset.timer));
    if (timeoutMs > 0) same.dataset.timer = String(setTimeout(() => same.remove(), timeoutMs));
    return same;
  }
  const el = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  if (action) {
    const b = h('button', { type: 'button', class: 'toast-action', onclick: () => { action.onClick(); el.remove(); } }, action.label);
    el.append(' ', b);
  }
  getContainer().append(el);
  if (timeoutMs > 0) el.dataset.timer = String(setTimeout(() => el.remove(), timeoutMs));
  return el;
}
