// Picked up / Delivered at a time other than now, and the one-tap "now" with its Undo (phases/11.1).
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import type { Outbox } from '../sync/outbox';
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { toast } from '../ui/toast';
import { wallOf } from './fuelForm';
import { readStampTime, STAMP_WORD, stampLabel, stampNow, stampPath, undoStamp, type StampKind } from './stamps';

let seq = 0;
const UNDO_MS = 8000;

/** One tap: save the time now, say so, and offer Undo for 8 seconds. */
export async function stampWithUndo(load: Load, kind: StampKind, outbox: Pick<Outbox, 'add' | 'changes' | 'discard'> = sharedOutbox()): Promise<void> {
  const id = await stampNow(outbox, load, kind, new Date());
  toast(`${STAMP_WORD[kind]} saved`, {
    type: 'success', timeoutMs: UNDO_MS,
    action: { label: 'Undo', onClick: () => { void undoStamp(outbox, id, load, kind).then(() => toast(`${STAMP_WORD[kind]} undone`, { type: 'info' })); } },
  });
}

export interface StampSheetOptions {
  load: Load;
  kind: StampKind;
  opener?: HTMLElement | null;
  outbox?: Pick<Outbox, 'add'>;
  now?(): Date;
}

/** "Other time": a date and a time (the device's clock). With a time already saved, it can also be cleared. */
export function openStampSheet(o: StampSheetOptions): SheetHandle {
  const n = ++seq;
  const outbox = o.outbox ?? sharedOutbox();
  const now = (o.now ?? (() => new Date()))();
  const saved = o.kind === 'pickedUp' ? o.load.pickedUpAt : o.load.deliveredAt;
  const start = saved && !Number.isNaN(Date.parse(saved)) ? new Date(saved) : now;
  const date = h('input', { id: `en-stamp-date-${n}`, class: 'ns-input en-input', type: 'date', name: 'date', value: wallOf(start).slice(0, 10) });
  const time = h('input', { id: `en-stamp-time-${n}`, class: 'ns-input en-input', type: 'time', name: 'time', value: wallOf(start).slice(11) });
  const err = h('p', { class: 'ns-form-error en-error', role: 'alert' });
  let sheet: SheetHandle | null = null;
  const done = (): void => { sheet?.close(); toast(`${STAMP_WORD[o.kind]} saved`, { type: 'success' }); };
  const clear = saved ? h('button', { type: 'button', class: 'ns-btn ns-btn-danger en-btn', onclick: () => {
    void outbox.add('load.stamp', stampPath(o.load.id), { kind: o.kind, at: null }).then(() => { sheet?.close(); toast(`${STAMP_WORD[o.kind]} cleared`, { type: 'info' }); });
  } }, 'Clear it') : null;
  const form = h('form', { class: 'ns-form en-form', novalidate: true },
    h('p', { class: 'en-sub' }, routeTitle(o.load), saved ? h('span', { class: 'en-hint' }, ` · now ${stampLabel(saved)}`) : null),
    h('div', { class: 'en-pair' },
      h('div', { class: 'ns-field' }, h('label', { for: date.id }, 'Date'), date),
      h('div', { class: 'ns-field' }, h('label', { for: time.id }, 'Time'), time)),
    err,
    h('div', { class: 'ns-form-actions' }, clear, h('button', { type: 'submit', class: 'ns-btn ns-btn-primary en-btn' }, 'Save')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const r = readStampTime(date.value, time.value, new Date());
    err.textContent = r.ok ? '' : r.error;
    if (!r.ok) return;
    void outbox.add('load.stamp', stampPath(o.load.id), { kind: o.kind, at: r.at }).then(done);
  });
  sheet = openSheet({ title: `${STAMP_WORD[o.kind]} at another time`, opener: o.opener ?? null, content: form });
  return sheet;
}
