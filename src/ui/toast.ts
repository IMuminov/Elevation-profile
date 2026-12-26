import { MOTION } from '../config';
import { h } from './dom';
import { canAnimate, fade } from './motion';

export type ToastType = 'info' | 'error' | 'success';

let container: HTMLElement | null = null;

function getContainer(): HTMLElement {
  if (!container || !container.isConnected) {
    container = h('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(container);
  }
  return container;
}

/** It fades down out of the way; the rest close up after. */
function leave(el: HTMLElement): void {
  if (!el.isConnected || el.dataset.leaving) return;
  if (!canAnimate(el)) return el.remove();
  el.dataset.leaving = 'true';
  fade(el, 0, MOTION.outMs, () => el.remove());
}

export interface ToastAction { label: string; onClick(): void }

export function toast(message: string, opts: { type?: ToastType; timeoutMs?: number; action?: ToastAction } = {}): HTMLElement {
  const { type = 'info', timeoutMs = 4000, action } = opts;
  // the same message already on screen (no button): shown once, kept a little longer, never stacked
  const same = action ? undefined : [...getContainer().children].find((c): c is HTMLElement => c instanceof HTMLElement && !c.dataset.leaving && c.classList.contains(`toast-${type}`) && c.textContent === message);
  if (same) {
    clearTimeout(Number(same.dataset.timer));
    if (timeoutMs > 0) same.dataset.timer = String(setTimeout(() => leave(same), timeoutMs));
    return same;
  }
  const el = h('div', { class: `toast toast-${type}`, role: type === 'error' ? 'alert' : 'status' }, message);
  if (action) {
    const b = h('button', { type: 'button', class: 'toast-action', onclick: () => { action.onClick(); leave(el); } }, action.label);
    el.append(' ', b);
  }
  getContainer().append(el);
  if (timeoutMs > 0) el.dataset.timer = String(setTimeout(() => leave(el), timeoutMs));
  return el;
}
