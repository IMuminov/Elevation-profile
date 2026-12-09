import { h } from '../../ui/dom';
import { toast } from '../../ui/toast';
import { financeApi, FinanceError } from '../api';
import { CATEGORY_LABEL, parseCents, usd } from '../format';
import type { Category, Entry, EntryStatus } from '../types';

const CREATABLE: Category[] = ['fuel', 'toll', 'other_expense', 'fixed', 'adjustment', 'deposit'];

export interface ExpenseTarget {
  /** Link to a load, or leave null for a week-level expense. */
  loadId: string | null;
  loadLabel: string | null;
  weekId: string | null;
  /** Counted estimates the new amount may replace (same load or week). */
  estimates: Entry[];
  /** Editing an existing manual entry. */
  edit?: Entry;
  defaultDate: string;
}

/** Add / correct / void an expense. Resolves true when something was saved. */
export function openExpenseDialog(t: ExpenseTarget): Promise<boolean> {
  return new Promise((resolve) => {
    const editing = t.edit;
    const err = h('p', { class: 'fin-form-error', role: 'alert', hidden: true });
    const cat = h('select', { id: 'fx-cat', required: true, disabled: Boolean(editing) },
      CREATABLE.map((c) => h('option', { value: c, selected: editing?.category === c }, CATEGORY_LABEL[c])));
    const amount = h('input', { id: 'fx-amt', inputmode: 'decimal', autocomplete: 'off', required: true, value: editing ? String(editing.amount_cents / 100) : '', placeholder: '0.00' });
    const date = h('input', { id: 'fx-date', type: 'date', required: true, value: editing?.posting_date ?? t.defaultDate });
    const status = h('select', { id: 'fx-status' },
      h('option', { value: 'actual', selected: editing?.status !== 'estimated' }, 'Actual'),
      h('option', { value: 'estimated', selected: editing?.status === 'estimated' }, 'Estimate'));
    const note = h('input', { id: 'fx-note', maxlength: 200, value: editing?.description ?? '' });
    const replaces = h('select', { id: 'fx-rep' }, h('option', { value: '' }, 'Nothing (new expense)'));
    const refreshReplaces = (): void => {
      replaces.replaceChildren(h('option', { value: '' }, 'Nothing (new expense)'),
        ...t.estimates.filter((e) => e.category === cat.value && e.status === 'estimated').map((e) => h('option', { value: e.id }, `Estimate ${usd(e.amount_cents)}${e.description ? ` · ${e.description}` : ''}`)));
    };
    cat.addEventListener('change', refreshReplaces);
    refreshReplaces();
    const dlg = h('dialog', { class: 'fin-dialog', 'aria-labelledby': 'fx-title' });
    const close = (saved: boolean): void => { dlg.close(); dlg.remove(); resolve(saved); };
    const key = crypto.randomUUID();
    const form = h('form', { method: 'dialog', class: 'fin-form' },
      h('h2', { id: 'fx-title' }, editing ? 'Correct expense' : 'Add expense'),
      h('p', { class: 'fin-hint' }, t.loadLabel ? `Linked to load ${t.loadLabel}` : 'Recorded for the week. Pump purchases stay at week level.'),
      h('label', { for: 'fx-cat' }, 'Category'), cat,
      h('label', { for: 'fx-amt' }, 'Amount (US $)'), amount,
      h('label', { for: 'fx-date' }, 'Posting date'), date,
      h('label', { for: 'fx-status' }, 'Amount is'), status,
      editing ? null : h('label', { for: 'fx-rep' }, 'Replaces'),
      editing ? null : replaces,
      h('label', { for: 'fx-note' }, 'Note'), note, err,
      h('div', { class: 'fin-actions' },
        editing ? h('button', { type: 'button', class: 'fin-btn fin-danger', onclick: () => void doVoid() }, 'Void') : null,
        h('button', { type: 'button', class: 'fin-btn', onclick: () => close(false) }, 'Cancel'),
        h('button', { type: 'submit', class: 'fin-btn fin-primary' }, 'Save')));
    const fail = (e: unknown): void => {
      err.hidden = false;
      err.textContent = e instanceof FinanceError && e.status === 409 ? 'This changed since you opened it. Close and reopen to see the latest.' : e instanceof Error ? e.message : 'Could not save';
    };
    async function doVoid(): Promise<void> {
      if (!editing || !window.confirm('Void this expense? It stays in the history but no longer counts.')) return;
      try { await financeApi.voidExpense(editing.id, editing.revision ?? 1); toast('Expense voided', { type: 'success' }); close(true); } catch (e) { fail(e); }
    }
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const cents = parseCents(amount.value);
      if (cents == null || cents === 0) { err.hidden = false; err.textContent = 'Enter an amount like 42.50'; return; }
      const run = editing
        ? financeApi.editExpense(editing.id, { expected_revision: editing.revision ?? 1, amount_cents: cents, posting_date: date.value, description: note.value, status: status.value })
        : financeApi.createExpense({
            category: cat.value as Category, amount_cents: cents, status: status.value as EntryStatus, posting_date: date.value,
            description: note.value || undefined, idempotency_key: key,
            ...(t.loadId ? { load_id: t.loadId } : t.weekId ? { week_id: t.weekId } : {}), ...(replaces.value ? { supersedes_id: replaces.value } : {}),
          });
      run.then(() => { toast('Saved', { type: 'success' }); close(true); }, fail);
    });
    dlg.addEventListener('cancel', () => close(false));
    dlg.append(form);
    document.body.append(dlg);
    dlg.showModal();
    amount.focus();
  });
}
