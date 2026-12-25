// "Correct the pickup and delivery times" (docs/WEEKS_TRIPS_PLAN.md §6.3 section 14, §9 Part 12): a sheet with the four
// moments, each prefilled with the time used now and its source; the recorded stops near each are offered as choices.
// Saved as a hand correction (the first source of §3.1); each moment can be cleared, and so can all of them.
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';
import { correctionRows, editFromInputs, fromLocalInput, toLocalInput } from '../work/corrections';
import type { EditMoment, EditsStore } from '../work/editsStore';
import type { Stop } from '../trip/types';
import type { Trip } from '../work/types';
import { localTimes, zoneName } from '../util/placeTime';
import { tripZones } from '../work/zones';
import { clockText, dayLabel, MOMENT_SRC, STOP_WORD } from './words';

export interface CorrectSheetOptions {
  trip: Trip;
  /** The recorded stops around the trip (`stopsAround`). */
  stops: readonly Stop[];
  edits: Pick<EditsStore, 'all' | 'set'>;
  opener?: HTMLElement | null;
}

let seq = 0;

const choiceText = (ts: number, s: Stop, zone: string): string => `${STOP_WORD[s.kind]}${s.placeLabel ? ` · ${s.placeLabel}` : ''} · ${dayLabel(ts, zone)}, ${clockText(ts, zone)}`;

export function openCorrectSheet(o: CorrectSheetOptions): SheetHandle {
  const n = ++seq;
  const edit = o.edits.all()[o.trip.id] ?? null;
  const rows = correctionRows(o.trip, edit, o.stops);
  const inputs = new Map<EditMoment, HTMLInputElement>();
  const ends = tripZones(o.trip);
  const zoneOf = (k: EditMoment): string => (k === 'pickupTs' || k === 'pickupEndTs' ? ends.from : ends.to);
  const groups = rows.map((r) => {
    const zone = zoneOf(r.key);
    const id = `wk-fix-${r.key}-${n}`;
    const input = h('input', { id, class: 'ns-input', type: 'datetime-local', name: r.key, value: r.current ? toLocalInput(r.current.ts, zone) : '' });
    inputs.set(r.key, input);
    const now = r.current ? `Used now: ${dayLabel(r.current.ts, zone)}, ${clockText(r.current.ts, zone)}${localTimes() ? ` ${zoneName(r.current.ts, zone)}` : ''} · ${MOMENT_SRC[r.current.src] ?? r.current.src}` : 'Used now: — no source has it';
    const choices = r.choices.length
      ? h('div', { class: 'wk-fix-choices', role: 'group', 'aria-label': `Recorded stops near: ${r.label}` },
        ...r.choices.map((c) => h('button', { type: 'button', class: 'wk-fix-choice', onclick: () => { input.value = toLocalInput(c.ts, zone); } }, choiceText(c.ts, c.stop, zone))))
      : null;
    const clear = h('button', { type: 'button', class: 'ns-btn wk-fix-clear', 'aria-label': `Clear: ${r.label}`, onclick: () => { input.value = ''; input.focus(); } }, 'Clear');
    return h('div', { class: 'ns-field wk-fix', 'data-moment': r.key },
      h('label', { for: id }, r.label),
      h('div', { class: 'wk-fix-row' }, input, clear),
      h('span', { class: 'ns-field-hint' }, now),
      choices);
  });
  const err = h('p', { class: 'ns-form-error', role: 'alert' });
  let sheet: SheetHandle | null = null;
  const clearAll = edit ? h('button', { type: 'button', class: 'ns-btn ns-btn-danger', onclick: () => { o.edits.set(o.trip.id, null); sheet?.close(); } }, 'Clear every correction') : null;
  const form = h('form', { class: 'ns-form wk-fix-form', novalidate: true },
    h('p', { class: 'ns-note' }, `${localTimes() ? 'Times are the local time at the shipper and at the receiver.' : 'Times on Eastern time (the week clock).'} A box left as it is keeps the time from its source; an empty box has no correction.`),
    ...groups, err,
    h('div', { class: 'ns-form-actions' }, clearAll, h('button', { type: 'submit', class: 'ns-btn ns-btn-primary' }, 'Save')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const values: Partial<Record<EditMoment, number | null>> = {};
    for (const r of rows) {
      const raw = inputs.get(r.key)?.value ?? '';
      const v = raw.trim() ? fromLocalInput(raw, zoneOf(r.key)) : null;
      if (raw.trim() && v === null) { err.textContent = `Enter a time for "${r.label}", or clear it.`; inputs.get(r.key)?.focus(); return; }
      values[r.key] = v;
    }
    o.edits.set(o.trip.id, editFromInputs(rows, values));
    sheet?.close();
  });
  sheet = openSheet({ title: 'Correct the pickup and delivery times', content: form, opener: o.opener ?? null });
  return sheet;
}
