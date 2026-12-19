// "Add a cost" (docs/WEEKS_TRIPS_PLAN.md §6.5, §4.7, R12): a sheet with Date (today), Kind (Parking · Scale · Repair ·
// Other, four buttons), Dollars and a Note. The same sheet changes or deletes a cost. It is a business expense of the
// week of its date, on no trip. `readCost` is pure.
import { localUndo } from '../ui/undo';
import { confirmAction } from '../ui/confirm';
import { COST_KINDS, COST_KIND_LABEL, kindOf, parseUsd, type CostKind, type CostStore, type OneOffExpense } from '../money/costs';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';

export interface CostDraft { date: string; kind: CostKind; dollars: string; note: string }

/** Checks a draft: a date, more than $0. The note is the cost's name; without one it is named after its kind. */
export function readCost(d: CostDraft): { ok: true; cost: Omit<OneOffExpense, 'id'> } | { ok: false; field: 'date' | 'dollars'; error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || Number.isNaN(Date.parse(`${d.date}T00:00:00Z`))) return { ok: false, field: 'date', error: 'Enter a date.' };
  const usd = parseUsd(d.dollars);
  if (!usd.ok) return { ok: false, field: 'dollars', error: usd.error };
  if (usd.value === null || usd.value <= 0) return { ok: false, field: 'dollars', error: 'Enter the dollars.' };
  const note = d.note.trim();
  return { ok: true, cost: { date: d.date, kind: d.kind, usd: usd.value, name: note || COST_KIND_LABEL[d.kind] } };
}

const newId = (): string => `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
let seq = 0;

export interface CostSheetOptions {
  store: CostStore;
  today: string;
  opener?: HTMLElement | null;
  /** The cost to change; none: a new one. */
  edit?: OneOffExpense;
  /** After a save: the date it was saved on (the page shows that week). */
  onSaved?(date: string): void;
}

export function openCostSheet(o: CostSheetOptions): SheetHandle {
  const e = o.edit;
  const n = ++seq;
  let kind: CostKind = e ? kindOf(e) : 'parking';
  const date = h('input', { id: `wk-cost-date-${n}`, class: 'ns-input', type: 'date', name: 'date', value: e?.date ?? o.today });
  const dollars = h('input', { id: `wk-cost-usd-${n}`, class: 'ns-input', type: 'text', name: 'dollars', inputmode: 'decimal', autocomplete: 'off', value: e ? String(e.usd) : '' });
  const note = h('input', { id: `wk-cost-note-${n}`, class: 'ns-input', type: 'text', name: 'note', value: e && e.name !== COST_KIND_LABEL[kindOf(e)] ? e.name : '' });
  const kinds = COST_KINDS.map((k) => h('button', { type: 'button', class: 'wk-kind', 'aria-pressed': String(k === kind), 'data-kind': k, onclick: () => pick(k) }, COST_KIND_LABEL[k]));
  const pick = (k: CostKind): void => { kind = k; kinds.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.kind === k))); };
  const err = h('p', { class: 'ns-form-error', role: 'alert' });
  let sheet: SheetHandle | null = null;
  const remove: HTMLElement | null = e ? h('button', {
    type: 'button', class: 'ns-btn ns-btn-danger',
    onclick: () => {
      confirmAction({
        title: 'Delete this cost?', message: 'It is removed from the week. You can undo it for a few seconds.', confirmLabel: 'Delete cost', danger: true, opener: remove,
        onConfirm: () => { const c = o.store.get(); o.store.set({ ...c, oneOffs: c.oneOffs.filter((x) => x.id !== e.id) }); sheet?.close(); localUndo('Cost deleted', 'Cost kept', () => o.store.set(c)); },
      });
    },
  }, 'Delete this cost') : null;
  const form = h('form', { class: 'ns-form wk-cost-form', novalidate: true },
    h('div', { class: 'ns-field' }, h('label', { for: date.id }, 'Date'), date),
    h('div', { class: 'ns-field', role: 'group', 'aria-labelledby': `wk-cost-kind-${n}` }, h('span', { id: `wk-cost-kind-${n}`, class: 'wk-field-label' }, 'Kind'), h('div', { class: 'wk-kinds' }, ...kinds)),
    h('div', { class: 'ns-field' }, h('label', { for: dollars.id }, 'Dollars'), dollars),
    h('div', { class: 'ns-field' }, h('label', { for: note.id }, 'Note'), note, h('span', { class: 'ns-field-hint' }, 'Optional: where, what for.')),
    err,
    h('div', { class: 'ns-form-actions' }, remove, h('button', { type: 'submit', class: 'ns-btn ns-btn-primary' }, e ? 'Save' : 'Add')));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const r = readCost({ date: date.value, kind, dollars: dollars.value, note: note.value });
    if (!r.ok) { err.textContent = r.error; (r.field === 'date' ? date : dollars).focus(); return; }
    const c = o.store.get();
    const oneOffs = e ? c.oneOffs.map((x) => (x.id === e.id ? { ...r.cost, id: e.id } : x)) : [...c.oneOffs, { ...r.cost, id: newId() }];
    o.store.set({ ...c, oneOffs });
    sheet?.close();
    localUndo(e ? 'Cost changed' : 'Cost added', e ? 'Change undone' : 'Cost not added', () => o.store.set(c));
    o.onSaved?.(r.cost.date);
  });
  sheet = openSheet({ title: e ? 'Change the cost' : 'Add a cost', content: form, opener: o.opener ?? null });
  dollars.focus({ preventScroll: true });
  return sheet;
}
