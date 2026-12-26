// Picked up / Delivered at a time other than now, and the one-tap "now" with its Undo (phases/11.1).
import '../styles/loads.css'; // the form's classes: Today opens this before Weeks or Settings loads them
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { sharedOutbox } from '../sync/shared';
import { toLocalInput } from '../work/corrections';
import { zoneName } from '../util/placeTime';
import { h } from '../ui/dom';
import { confirmAction } from '../ui/confirm';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { toast } from '../ui/toast';
import { saveWithUndo, type UndoOutbox } from '../ui/undo';
import { readStampTime, stampConflict, STAMP_WORD, stampLabel, stampPath, stampZone, type StampConflict, type StampKind } from './stamps';

let seq = 0;

const short = (ts: number, timeZone: string): string => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone }).format(ts);
const dayOnly = (ts: number, timeZone: string): string => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone }).format(ts);

/** "That time is after Houston, TX → Queens, NY was picked up (Dec 15, 6:10 AM)." */
export function conflictText(c: StampConflict, kind: StampKind): string {
  const zone = stampZone(c.load, 'pickedUp');
  const when = c.tapped ? short(c.at, zone) : `pickup date ${dayOnly(c.at, zone)}`;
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
      h('p', { class: 'en-sub' }, `${STAMP_WORD[o.kind]} · ${routeTitle(o.load)} · ${short(o.ts, stampZone(o.load, o.kind))}`),
      h('p', { role: 'alert' }, conflictText(c, o.kind)),
      h('div', { class: 'ns-form-actions' },
        h('button', { type: 'button', class: 'ns-btn en-btn', onclick: () => { sheet?.close(); toast('Nothing was saved', { type: 'info' }); } }, 'Cancel'),
        h('button', { type: 'button', class: 'ns-btn ns-btn-primary en-btn', onclick: () => { sheet?.close(); o.save(); } }, 'Save anyway'))),
  });
  return sheet;
}

/** A tap on Picked up / Delivered: a confirm page first (owner, 2026-12-18: a stray tap must not save it), then the
 *  time of the confirm is saved with Undo. A time that does not fit is asked about instead (that is its confirm). */
export function stampWithUndo(load: Load, kind: StampKind, outbox: UndoOutbox = sharedOutbox(), loads?: readonly Load[], opener?: HTMLElement | null): SheetHandle | null {
  const tapped = Date.now();
  if (loads && stampConflict(load, kind, tapped, loads)) {
    return confirmIfOdd({ load, kind, ts: tapped, loads, opener, save: () => { void saveStamp(outbox, load, kind, new Date().toISOString()); } });
  }
  return confirmAction({
    title: `${STAMP_WORD[kind]} now?`,
    message: kind === 'pickedUp' ? 'Mark this load as picked up at the time you confirm.' : 'Mark this load as delivered at the time you confirm.',
    details: [routeTitle(load)],
    confirmLabel: `Yes, ${STAMP_WORD[kind].toLowerCase()}`,
    opener,
    onConfirm: () => { void saveStamp(outbox, load, kind, new Date().toISOString()); },
  });
}

/** Saves a time (or clears it with null), with Undo. */
function saveStamp(outbox: UndoOutbox, load: Load, kind: StampKind, at: string | null): Promise<string> {
  return saveWithUndo(outbox, {
    kind: 'load.stamp', path: stampPath(load.id), body: { kind, at },
    message: at === null ? `${STAMP_WORD[kind]} cleared` : `${STAMP_WORD[kind]} saved`,
    undone: at === null ? `${STAMP_WORD[kind]} kept` : `${STAMP_WORD[kind]} not saved`,
  });
}

export interface StampSheetOptions {
  load: Load;
  kind: StampKind;
  opener?: HTMLElement | null;
  outbox?: UndoOutbox;
  /** All the loads: a time that does not fit is asked about before it is saved. */
  loads?: readonly Load[];
  now?(): Date;
}

/** "Other time": a date and a time (on the clock of `stampZone`). With a time already saved, it can also be cleared. */
export function openStampSheet(o: StampSheetOptions): SheetHandle {
  const n = ++seq;
  const outbox = o.outbox ?? sharedOutbox();
  const now = (o.now ?? (() => new Date()))();
  const saved = o.kind === 'pickedUp' ? o.load.pickedUpAt : o.load.deliveredAt;
  const zone = stampZone(o.load, o.kind);
  const start = toLocalInput(saved && !Number.isNaN(Date.parse(saved)) ? Date.parse(saved) : now.getTime(), zone);
  const date = h('input', { id: `en-stamp-date-${n}`, class: 'ns-input en-input', type: 'date', name: 'date', value: start.slice(0, 10) });
  const time = h('input', { id: `en-stamp-time-${n}`, class: 'ns-input en-input', type: 'time', name: 'time', value: start.slice(11) });
  const err = h('p', { class: 'ns-form-error en-error', role: 'alert' });
  let sheet: SheetHandle | null = null;
  const clear: HTMLElement | null = saved ? h('button', { type: 'button', class: 'ns-btn ns-btn-danger en-btn', onclick: () => {
    confirmAction({
      title: `Clear the ${STAMP_WORD[o.kind].toLowerCase()} time?`, message: `The saved time (${stampLabel(saved, zone)}) is removed from this load.`,
      details: [routeTitle(o.load)], confirmLabel: 'Clear it', danger: true, opener: clear,
      onConfirm: () => { sheet?.close(); void saveStamp(outbox, o.load, o.kind, null); },
    });
  } }, 'Clear it') : null;
  const form = h('form', { class: 'ns-form en-form', novalidate: true },
    h('p', { class: 'en-sub' }, routeTitle(o.load), saved ? h('span', { class: 'en-hint' }, ` · now ${stampLabel(saved, zone)}`) : null),
    h('div', { class: 'en-pair' },
      h('div', { class: 'ns-field' }, h('label', { for: date.id }, 'Date'), date),
      h('div', { class: 'ns-field' }, h('label', { for: time.id }, `Time (${zoneName(now.getTime(), zone)})`), time)),
    err,
    h('div', { class: 'ns-form-actions' }, clear, h('button', { type: 'submit', class: 'ns-btn ns-btn-primary en-btn' }, 'Save')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const r = readStampTime(date.value, time.value, new Date(), zone);
    err.textContent = r.ok ? '' : r.error;
    if (!r.ok) return;
    const at = r.at;
    confirmIfOdd({ load: o.load, kind: o.kind, ts: Date.parse(at), loads: o.loads, opener: o.opener, save: () => { sheet?.close(); void saveStamp(outbox, o.load, o.kind, at); } });
  });
  sheet = openSheet({ title: `${STAMP_WORD[o.kind]} at another time`, opener: o.opener ?? null, content: form });
  return sheet;
}
