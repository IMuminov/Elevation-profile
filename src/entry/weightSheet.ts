// "Scale weight": one big number field for a load (phases/10.4). The change goes to the outbox (`load.weight`).
import '../styles/loads.css'; // the form's classes: Today opens this before Weeks or Settings loads them
import { ENTRY } from '../config';
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { saveWithUndo, type UndoOutbox } from '../ui/undo';
import { cargoLine, checkWeight } from './weightForm';

let seq = 0;

export interface WeightSheetOptions {
  load: Pick<Load, 'id' | 'pickup' | 'delivery' | 'loadNo'>;
  opener?: HTMLElement | null;
  outbox?: UndoOutbox;
}

export function openWeightSheet(o: WeightSheetOptions): SheetHandle {
  const n = ++seq;
  const outbox = o.outbox ?? sharedOutbox();
  const input = h('input', { id: `en-weight-${n}`, class: 'ns-input en-input en-big', name: 'scaleLbs', type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: 'for example 78000' });
  const err = h('p', { class: 'ns-form-error en-error', role: 'alert', id: `en-weight-err-${n}` });
  input.setAttribute('aria-describedby', err.id);
  const line = h('p', { class: 'en-total', role: 'status', 'aria-live': 'polite' });
  input.addEventListener('input', () => { line.textContent = cargoLine(input.value, ENTRY.weight); });
  let sheet: SheetHandle | null = null;
  const form = h('form', { class: 'ns-form en-form', novalidate: true },
    h('p', { class: 'en-sub' }, o.load.pickup || o.load.delivery ? routeTitle(o.load as Load) : o.load.loadNo ? `Load ${o.load.loadNo}` : 'This load'),
    h('div', { class: 'ns-field' }, h('label', { for: input.id }, 'What the scale showed (truck, trailer and load, in pounds)'), input, err),
    line,
    h('div', { class: 'ns-form-actions' },
      h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => sheet?.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'ns-btn ns-btn-primary en-btn' }, 'Save')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const r = checkWeight(input.value, ENTRY.weight);
    err.textContent = r.ok ? '' : r.error;
    if (!r.ok) { input.focus(); return; }
    void saveWithUndo(outbox, {
      kind: 'load.weight', path: `/loads/${encodeURIComponent(o.load.id)}/weight`, body: { scaleLbs: r.scaleLbs },
      message: typeof navigator !== 'undefined' && navigator.onLine === false ? 'Weight saved on this phone. It will be sent when there is a connection.' : 'Weight saved',
      undone: 'Weight not saved',
    }).then(() => { sheet?.close(); });
  });
  sheet = openSheet({ title: 'Scale weight', opener: o.opener ?? null, content: form });
  input.focus();
  return sheet;
}
