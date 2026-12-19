// The rate and deleting a load (phases/11.3): a one-field sheet and a confirm that names the route.
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { saveWithUndo, type UndoOutbox } from '../ui/undo';
import { ENTRY } from '../config';
import { parseNumber } from './fuelForm';

let seq = 0;
const loadPath = (id: string, what: 'rate' | 'delete'): string => `/loads/${encodeURIComponent(id)}/${what}`;

/** The rate in dollars ("2,150", "$2150.50"), or an error in plain words. The bot allows a plain positive number. */
export function checkRate(text: string): { ok: true; rate: number } | { ok: false; error: string } {
  const n = parseNumber(text.trim().replace(/^\$/, ''));
  if (n === null || n < ENTRY.rate.min || n >= ENTRY.rate.max) return { ok: false, error: `Rate: dollars for the whole load, like 2150 (from ${ENTRY.rate.min} to ${ENTRY.rate.max - 1})` };
  return { ok: true, rate: Math.round(n * 100) / 100 };
}

export function openRateSheet(o: { load: Load; opener?: HTMLElement | null; outbox?: UndoOutbox }): SheetHandle {
  const n = ++seq;
  const outbox = o.outbox ?? sharedOutbox();
  const input = h('input', { id: `en-rate-${n}`, class: 'ns-input en-input en-big', name: 'rate', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'for example 2150', value: o.load.rate != null ? String(o.load.rate) : '' });
  const err = h('p', { class: 'ns-form-error en-error', role: 'alert' });
  let sheet: SheetHandle | null = null;
  const form = h('form', { class: 'ns-form en-form', novalidate: true },
    h('p', { class: 'en-sub' }, routeTitle(o.load)),
    h('div', { class: 'ns-field' }, h('label', { for: input.id }, 'Rate for the whole load, in dollars'), input, err),
    h('div', { class: 'ns-form-actions' },
      h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => sheet?.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'ns-btn ns-btn-primary en-btn' }, 'Save')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const r = checkRate(input.value);
    err.textContent = r.ok ? '' : r.error;
    if (!r.ok) { input.focus(); return; }
    void saveWithUndo(outbox, { kind: 'load.rate', path: loadPath(o.load.id, 'rate'), body: { rate: r.rate }, message: 'Rate saved', undone: 'Rate not changed' }).then(() => { sheet?.close(); });
  });
  sheet = openSheet({ title: 'Rate', opener: o.opener ?? null, content: form });
  input.focus();
  input.select();
  return sheet;
}

/** "Delete load": a confirm that names the route; nothing is deleted before the second tap, and Undo for a few seconds after. */
export function confirmDeleteLoad(o: { load: Load; opener?: HTMLElement | null; outbox?: UndoOutbox; onDeleted?(): void }): SheetHandle {
  const outbox = o.outbox ?? sharedOutbox();
  let sheet: SheetHandle | null = null;
  sheet = openSheet({
    title: 'Delete this load?', opener: o.opener ?? null,
    content: h('div', { class: 'ns-form en-form' },
      h('p', null, `${routeTitle(o.load)} will be deleted. You can undo it for a few seconds.`),
      h('div', { class: 'ns-form-actions' },
        h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => sheet?.close() }, 'Keep it'),
        h('button', { type: 'button', class: 'ns-btn ns-btn-danger en-btn', onclick: () => {
          void saveWithUndo(outbox, { kind: 'load.delete', path: loadPath(o.load.id, 'delete'), body: {}, message: 'Load deleted', undone: 'Load kept' }).then(() => { sheet?.close(); o.onDeleted?.(); });
        } }, 'Delete load'))),
  });
  return sheet;
}
