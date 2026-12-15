// "Log in": a code from the bot (/app), and Telegram's login button. Shown by Weeks while logged out.
import { LOADS } from '../config';
import { isNative } from '../native/bridge';
import { h } from '../ui/dom';
import { claimDevice, fetchBotUsername } from './api';
import { fromWidget, saveAuth } from './auth';
import { cleanCode, deviceName, formatCode, isCompleteCode } from './code';

/** The "Code from the bot" form. `onLogin` runs once the login is saved. */
function codeForm(onLogin: () => void): HTMLElement {
  const input = h('input', {
    id: 'loads-code', class: 'loads-code-input', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code',
    maxlength: '14', placeholder: '1234 5678 9012', 'aria-describedby': 'loads-code-help loads-code-error',
  });
  const error = h('p', { id: 'loads-code-error', class: 'loads-note loads-code-error', 'aria-live': 'polite' });
  const button = h('button', { type: 'submit', class: 'loads-code-button', disabled: true }, 'Log in');
  const form = h('form', { class: 'loads-code', novalidate: true },
    h('label', { for: 'loads-code' }, 'Code from the bot'),
    h('div', { class: 'loads-code-row' }, input, button),
    error,
    h('p', { id: 'loads-code-help', class: 'fin-hint' }, 'In Telegram, send /app to your bot. It answers with a code.'));
  const sync = (): void => { button.disabled = !isCompleteCode(input.value); };
  input.addEventListener('input', () => { input.value = formatCode(input.value); error.textContent = ''; sync(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!isCompleteCode(input.value) || button.dataset.busy) return;
    button.dataset.busy = '1';
    button.disabled = true;
    button.classList.add('is-busy');
    button.textContent = 'Logging in…';
    claimDevice(cleanCode(input.value), deviceName(navigator.userAgent, isNative())).then(
      (auth) => { saveAuth(auth); onLogin(); },
      (err: unknown) => {
        error.textContent = err instanceof Error ? err.message : 'That did not work. Try again.';
        delete button.dataset.busy;
        button.classList.remove('is-busy');
        button.textContent = 'Log in';
        sync();
        input.focus();
      });
  });
  return form;
}

/** `note` says why the last login was dropped; `onLogin` runs once the account is confirmed (the login is saved). */
export function loginSection(note: string, onLogin: () => void): HTMLElement {
  const widget = h('div', { class: 'loads-widget' }, h('p', { class: 'fin-hint' }, 'Loading the Telegram button…'));
  const telegram = h('div', { class: 'loads-telegram' },
    h('h3', null, 'Log in with Telegram'),
    h('p', null, 'Use the Telegram account that owns your load-board bot. Telegram confirms it is you; there is no password.'),
    widget,
    h('p', { class: 'fin-hint' }, 'Or, in Telegram, tap 🌐 Open Finance under a message from your bot.'));
  const code = codeForm(onLogin);
  const el = h('section', { class: 'loads-login' },
    h('h2', null, 'Log in'),
    note ? h('p', { class: 'loads-note', role: 'alert' }, note) : null,
    ...(isNative() ? [code, telegram] : [telegram, code]));
  fetchBotUsername().then((username) => {
    (window as unknown as { epTelegramAuth?: (u: Record<string, unknown>) => void }).epTelegramAuth = (u) => {
      const a = fromWidget(u);
      if (a) { saveAuth(a); onLogin(); }
    };
    const s = document.createElement('script');
    s.async = true;
    s.src = LOADS.widgetSrc;
    s.dataset.telegramLogin = username;
    s.dataset.size = 'large';
    s.dataset.onauth = 'epTelegramAuth(user)';
    widget.replaceChildren(s);
  }, (e: unknown) => { widget.replaceChildren(h('p', { class: 'loads-note' }, e instanceof Error ? e.message : 'The bot is not reachable.')); });
  return el;
}
