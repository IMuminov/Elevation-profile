// One small form in a sheet: the number sheets of Money → Costs, "Add a cost", and the inline editors.
import { confirmAction } from '../ui/confirm';
import { parseUsd } from '../money/costs';
import { h } from '../ui/dom';
import { openSheet, type SheetHandle } from '../ui/sheet';

export interface FormField {
  id: string;
  label: string;
  kind: 'text' | 'usd' | 'date';
  value?: string;
  /** A short hint under the box (the unit, for example "per week"). */
  hint?: string;
  /** An empty box is an error. Money boxes: empty means "none" (null) unless required. */
  required?: boolean;
}
export type FormValues = Record<string, string | number | null>;

export interface FormSheetOptions {
  title: string;
  fields: readonly FormField[];
  submitLabel?: string;
  /** A second, destructive button (Remove). */
  remove?: { label: string; onRemove(): void };
  opener?: HTMLElement | null;
  /** Receives the parsed values: money as a number or null, text trimmed, dates as 'YYYY-MM-DD'. */
  onSubmit(values: FormValues): void;
}

/** Checks the boxes and returns the parsed values, or the first error with the field it belongs to. Pure. */
export function readForm(fields: readonly FormField[], raw: Readonly<Record<string, string>>): { ok: true; values: FormValues } | { ok: false; id: string; error: string } {
  const values: FormValues = {};
  for (const f of fields) {
    const text = (raw[f.id] ?? '').trim();
    if (f.kind === 'usd') {
      const r = parseUsd(text);
      if (!r.ok) return { ok: false, id: f.id, error: r.error };
      if (r.value === null && f.required) return { ok: false, id: f.id, error: `Enter ${f.label.toLowerCase()}.` };
      values[f.id] = r.value;
    } else if (f.kind === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00Z`))) return { ok: false, id: f.id, error: 'Enter a date.' };
      values[f.id] = text;
    } else {
      if (!text && f.required) return { ok: false, id: f.id, error: `Enter ${f.label.toLowerCase()}.` };
      values[f.id] = text;
    }
  }
  return { ok: true, values };
}

/** Builds the labelled boxes and the Save button; `submit` runs with the parsed values once they are valid. */
export function formElement(fields: readonly FormField[], submitLabel: string, submit: (v: FormValues) => void, extra: HTMLElement[] = []): HTMLFormElement {
  const err = h('p', { class: 'ns-form-error', role: 'alert' });
  const inputs = new Map<string, HTMLInputElement>();
  const rows = fields.map((f, i) => {
    const id = `ns-f-${f.id}-${i}-${Math.random().toString(36).slice(2, 7)}`;
    const input = h('input', {
      id, class: 'ns-input', name: f.id, value: f.value ?? '',
      type: f.kind === 'date' ? 'date' : 'text', ...(f.kind === 'usd' ? { inputmode: 'decimal', autocomplete: 'off' } : {}),
    });
    inputs.set(f.id, input);
    return h('div', { class: 'ns-field' }, h('label', { for: id }, f.label), input, f.hint ? h('span', { class: 'ns-field-hint' }, f.hint) : null);
  });
  const form = h('form', { class: 'ns-form', novalidate: true }, ...rows, err, h('div', { class: 'ns-form-actions' }, ...extra, h('button', { type: 'submit', class: 'ns-btn ns-btn-primary' }, submitLabel)));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw: Record<string, string> = {};
    for (const [id, el] of inputs) raw[id] = el.value;
    const r = readForm(fields, raw);
    if (!r.ok) { err.textContent = r.error; inputs.get(r.id)?.focus(); return; }
    err.textContent = '';
    submit(r.values);
  });
  return form;
}

export function openFormSheet(o: FormSheetOptions): SheetHandle {
  let sheet: SheetHandle | null = null;
  const remove = o.remove
    ? h('button', { type: 'button', class: 'ns-btn ns-btn-danger', onclick: (ev: MouseEvent) => {
      confirmAction({ title: `${o.remove?.label ?? 'Remove'}?`, message: 'You can undo it for a few seconds.', confirmLabel: 'Remove', danger: true, opener: ev.currentTarget as HTMLElement,
        onConfirm: () => { o.remove?.onRemove(); sheet?.close(); } });
    } }, o.remove.label)
    : null;
  const form = formElement(o.fields, o.submitLabel ?? 'Save', (v) => { o.onSubmit(v); sheet?.close(); }, remove ? [remove] : []);
  sheet = openSheet({ title: o.title, content: form, opener: o.opener });
  form.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  return sheet;
}
