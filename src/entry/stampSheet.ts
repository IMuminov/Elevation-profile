// Picked up / Delivered at a time other than now, and the one-tap "now" with its Undo (phases/11.1).
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import type { Outbox } from '../sync/outbox';
import { sharedOutbox } from '../sync/shared';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { toast } from '../ui/toast';
import { wallOf } from './fuelForm';
import { readStampTime, stampConflict, STAMP_WORD, stampLabel, stampNow, stampPath, undoStamp, type StampConflict, type StampKind } from './stamps';

let seq = 0;
const UNDO_MS = 8000;

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const DAY_ONLY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

/** "That time is after Houston, TX → Queens, NY was picked up (Dec 15, 6:10 AM)." */
export function conflictText(c: StampConflict, kind: StampKind): string {
  const when = c.tapped ? SHORT.format(c.at) : `pickup date ${DAY_ONLY.format(c.at)}`;
  return `That time is after ${routeTitle(c.load)} was picked up (${when}). The ${STAMP_WORD[kind]} time may be on the wrong load.`;
}

/** Asks "Save anyway?" when the time does not fit (`stampConflict`); runs `save` at once when it does. */
export function confirmIfOdd(o: { load: Load; kind: StampKind; ts: number; loads?: readonly Load[]; opener?: HTMLElement | null; save(): void }): SheetHandle | null {
  const c = o.loads ? stampConflict(o.load, o.kind, o.ts, o.loads) : null;
  if (!c) { o.save(); return null; }
  let sheet: SheetHandle | null = null;
  sheet = openSheet({
    title: 'Is this the right load?', opener: o.opener ?? null,
    content: h('div', { class: 'ns-form en-form' },
      h('p', { class: 'en-sub' }, `${STAMP_WORD[o.kind]} · ${routeTitle(o.load)} · ${SHORT.format(o.ts)}`),
      h('p', { role: 'alert' }, conflictText(c, o.kind)),
      h('div', { class: 'ns-form-actions' },
        h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => { sheet?.close(); toast('Nothing was saved', { type: 'info' }); } }, 'Cancel'),
        h('button', { type: 'button', class: 'ns-btn ns-btn-primary en-btn', onclick: () => { sheet?.close(); o.save(); } }, 'Save anyway'))),
  });
  return sheet;
}

/** One tap: save the time now, say so, and offer Undo for 8 seconds. With `loads`, a time that does not fit is asked
 *  about first. */
export function stampWithUndo(load: Load, kind: StampKind, outbox: Pick<Outbox, 'add' | 'changes' | 'discard'> = sharedOutbox(), loads?: readonly Load[], opener?: HTMLElement | null): void {
  const now = new Date();
  confirmIfOdd({ load, kind, ts: now.getTime(), loads, opener, save: () => { void saveNow(load, kind, outbox, now); } });
}

async function saveNow(load: Load, kind: StampKind, outbox: Pick<Outbox, 'add' | 'changes' | 'discard'>, now: Date): Promise<void> {
  const id = await stampNow(outbox, load, kind, now);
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
  /** All the loads: a time that does not fit is asked about before it is saved. */
  loads?: readonly Load[];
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
    const at = r.at;
    confirmIfOdd({ load: o.load, kind: o.kind, ts: Date.parse(at), loads: o.loads, opener: o.opener, save: () => { void outbox.add('load.stamp', stampPath(o.load.id), { kind: o.kind, at }).then(done); } });
  });
  sheet = openSheet({ title: `${STAMP_WORD[o.kind]} at another time`, opener: o.opener ?? null, content: form });
  return sheet;
}
