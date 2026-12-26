// "Add a load": paste (or share) the load's text, optionally the rate, Save (phases/11.2). The bot reads the text exactly
// as if it were forwarded in the chat; if it refuses, the outbox's list offers Edit, which reopens this sheet.
import '../styles/loads.css'; // the form's classes: Today opens this before Weeks or Settings loads them
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { toast } from '../ui/toast';
import { saveWithUndo, type UndoOutbox } from '../ui/undo';
import { checkRate } from './loadActions';
import { checkLoadText } from './loadText';

let seq = 0;

export interface LoadSheetOptions {
  text?: string;
  rate?: number | null;
  opener?: HTMLElement | null;
  outbox?: UndoOutbox;
  uuid?(): string;
}

export function openLoadSheet(o: LoadSheetOptions = {}): SheetHandle {
  const n = ++seq;
  const outbox = o.outbox ?? sharedOutbox();
  const area = h('textarea', { id: `en-load-text-${n}`, class: 'ns-input en-input en-area', name: 'text', rows: 8, autocomplete: 'off', spellcheck: 'false' });
  area.value = o.text ?? '';
  const rate = h('input', { id: `en-load-rate-${n}`, class: 'ns-input en-input', name: 'rate', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'optional, like 2150', value: o.rate != null ? String(o.rate) : '' });
  const textErr = h('p', { class: 'ns-form-error en-error', role: 'alert' });
  const rateErr = h('p', { class: 'ns-form-error en-error', role: 'alert' });
  const canPaste = typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';
  const paste = canPaste ? h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => {
    void navigator.clipboard.readText().then((t) => { if (t.trim()) { area.value = t; area.focus(); } }, () => toast('The phone did not allow pasting. Paste into the box by hand.', { type: 'info' }));
  } }, 'Paste') : null;
  let sheet: SheetHandle | null = null;
  const form = h('form', { class: 'ns-form en-form', novalidate: true },
    h('div', { class: 'ns-field' }, h('label', { for: area.id }, 'Paste the load here'), area, textErr, paste),
    h('div', { class: 'ns-field' }, h('label', { for: rate.id }, 'Rate in dollars'), rate, rateErr),
    h('div', { class: 'ns-form-actions' },
      h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => sheet?.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'ns-btn ns-btn-primary en-btn' }, 'Save')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const r = checkLoadText(area.value, rate.value, checkRate);
    textErr.textContent = !r.ok && r.field === 'text' ? r.error : '';
    rateErr.textContent = !r.ok && r.field === 'rate' ? r.error : '';
    if (!r.ok) { (r.field === 'text' ? area : rate).focus(); return; }
    const clientId = (o.uuid ?? (() => crypto.randomUUID()))();
    void saveWithUndo(outbox, {
      kind: 'load.text', path: '/loads/text', body: { clientId, text: r.text, ...(r.rate !== null ? { rate: r.rate } : {}) },
      message: typeof navigator !== 'undefined' && navigator.onLine === false ? 'Load saved on this phone. It will be sent when there is a connection.' : 'Load saved',
      undone: 'Load not saved',
    }).then(() => { sheet?.close(); });
  });
  sheet = openSheet({ title: 'Add a load', opener: o.opener ?? null, content: form });
  area.focus();
  return sheet;
}
