// "Log in with Telegram": the widget that tells the load-board bot who is asking. Shown by Money while logged out.
import { LOADS } from '../config';
import { h } from '../ui/dom';
import { fetchBotUsername } from './api';
import { fromWidget, saveAuth } from './auth';

/** `note` says why the last login was dropped; `onLogin` runs once Telegram confirmed the account (the login is saved). */
export function loginSection(note: string, onLogin: () => void): HTMLElement {
  const widget = h('div', { class: 'loads-widget' }, h('p', { class: 'fin-hint' }, 'Loading the Telegram button…'));
  const el = h('section', { class: 'loads-login' },
    h('h2', null, 'Log in with Telegram'),
    note ? h('p', { class: 'loads-note', role: 'alert' }, note) : null,
    h('p', null, 'Use the Telegram account that owns your load-board bot. Telegram confirms it is you; there is no password.'),
    widget,
    h('p', { class: 'fin-hint' }, 'Or, in Telegram, tap 🌐 Open Finance under a message from your bot.'));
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
