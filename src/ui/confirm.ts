// A confirm page for anything that changes data and cannot simply be taken back (owner, 2026-12-18): nothing happens
// until the second, deliberate tap. Cancel, Esc or a tap outside leaves everything as it was.
import { h } from './dom';
import { openSheet, type SheetHandle } from './sheet';

export interface ConfirmOptions {
  title: string;
  /** One or two plain sentences: what will happen. */
  message: string;
  /** The button that does it, e.g. "Delete load". */
  confirmLabel: string;
  /** Red button (delete, reset, log out). */
  danger?: boolean;
  opener?: HTMLElement | null;
  onConfirm(): void;
  /** Extra lines under the message (e.g. the load and the time). */
  details?: readonly string[];
}

export function confirmAction(o: ConfirmOptions): SheetHandle {
  let sheet: SheetHandle | null = null;
  const go = h('button', {
    type: 'button', class: `ns-btn ${o.danger ? 'ns-btn-danger' : 'ns-btn-primary'} en-btn`, 'data-confirm': 'yes',
    onclick: () => { sheet?.close(); o.onConfirm(); },
  }, o.confirmLabel);
  sheet = openSheet({
    title: o.title, opener: o.opener ?? null,
    content: h('div', { class: 'ns-form en-form ns-confirm' },
      h('p', {}, o.message),
      ...(o.details ?? []).map((d) => h('p', { class: 'en-sub' }, d)),
      h('div', { class: 'ns-form-actions' },
        h('button', { type: 'button', class: 'ns-btn en-btn', 'data-confirm': 'no', onclick: () => sheet?.close() }, 'Cancel'),
        go)),
  });
  return sheet;
}
