import '../styles/finance.css';
import { FINANCE } from '../config';
import { h } from '../ui/dom';
import { financeApi } from './api';

function validFinanceUrl(text: string): string | null {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.origin === location.origin) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function savedFinanceUrl(): string | null {
  const configured = validFinanceUrl(FINANCE.urlEnv);
  try {
    return validFinanceUrl(localStorage.getItem(FINANCE.urlStorageKey) ?? '') ?? configured;
  } catch {
    return null;
  }
}

function showFinanceAccess(): void {
  if (document.getElementById('finance-access')) return;

  const url = savedFinanceUrl();
  const dialog = h('dialog', { id: 'finance-access', class: 'fin-dialog', 'aria-labelledby': 'finance-access-title' });
  const status = h('p', { class: 'fin-hint', role: 'status' }, 'Open your private dashboard and sign in to view your loads and expenses.');
  const unavailable = h('p', { class: 'fin-hint' }, 'This site has no Finance dashboard address set. Finance becomes available once the private dashboard is deployed and connected.');
  const link = h('a', { class: 'fin-btn fin-primary', target: '_blank', rel: 'noopener noreferrer' }, 'Open private dashboard');
  const close = h('button', { type: 'button', class: 'fin-btn', onclick: () => dialog.close() }, 'Close');
  const input = h('input', { id: 'finance-address', type: 'url', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', required: true, value: url ?? '' });
  const error = h('p', { class: 'fin-form-error', role: 'alert', hidden: true });
  const form = h('form', { class: 'fin-form' },
    h('label', { for: 'finance-address' }, 'Private dashboard HTTPS address'), input, error,
    h('div', { class: 'fin-actions' }, h('button', { type: 'submit', class: 'fin-btn' }, 'Save address')));
  const setup = h('details', null, h('summary', null, 'Set dashboard address'), form);

  function updateLink(address: string | null): void {
    status.hidden = !address;
    unavailable.hidden = Boolean(address);
    if (address) link.href = address;
    link.hidden = !address;
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const address = validFinanceUrl(input.value);
    error.hidden = Boolean(address);
    if (!address) {
      error.textContent = 'Enter the HTTPS address of the private Finance dashboard.';
      return;
    }
    try {
      localStorage.setItem(FINANCE.urlStorageKey, address);
    } catch {
      // The link still works for this visit.
    }
    updateLink(address);
    setup.open = false;
    link.focus();
  });

  updateLink(url);
  dialog.append(h('div', { class: 'fin-form' },
    h('h2', { id: 'finance-access-title' }, 'Finance access'),
    unavailable, status, setup, h('div', { class: 'fin-actions' }, close, link)));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

export async function resolveFinanceEntry(): Promise<boolean> {
  // Probe again on each click so a brief outage cannot block Finance until a reload.
  if (await financeApi.available()) return true;
  showFinanceAccess();
  return false;
}
