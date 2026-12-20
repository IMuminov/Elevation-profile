// Start driving / Stop: one action, asked for from anywhere with the `ep:start-nav` and `ep:stop-nav` events (the Route
// card's button, the drive bar's Stop, the app opening during a live load). The first start shows the safety notice.
import type { LiveController } from '../live/controller';
import type { Store } from '../state/store';
import { h } from './dom';

const SAFETY_KEY = 'ep:safety-ack';

function safetyAcked(): boolean {
  try {
    return localStorage.getItem(SAFETY_KEY) === '1';
  } catch {
    return false;
  }
}

export function startDriveStart(store: Store, live: LiveController): void {
  const dlg = h(
    'dialog',
    { class: 'settings-dialog', 'aria-labelledby': 'safety-title' },
    h(
      'form',
      { method: 'dialog' },
      h('h2', { id: 'safety-title' }, 'Safety notice'),
      h('p', null, 'Do not operate the app while driving. Always follow road signs and local laws.'),
      h('p', null, 'Elevation data is approximate and this app is an aid, not a navigation system. Have a passenger operate it or stop safely first.'),
      h(
        'div',
        { class: 'dlg-actions' },
        h('button', { type: 'submit', value: 'cancel', class: 'dlg-btn' }, 'Cancel'),
        h('button', { type: 'submit', value: 'ok', class: 'dlg-btn primary' }, 'I understand'),
      ),
    ),
  );
  document.body.append(dlg);
  let pending: (() => void) | null = null;
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'ok') {
      try {
        localStorage.setItem(SAFETY_KEY, '1');
      } catch {
        /* not remembered */
      }
      pending?.();
    }
    pending = null;
  });
  const withSafety = (fn: () => void) => {
    if (safetyAcked()) return fn();
    pending = fn;
    dlg.returnValue = '';
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else fn();
  };
  window.addEventListener('ep:start-nav', () => {
    if (store.get().profile === null || store.get().liveMode !== 'off') return;
    withSafety(() => live.startGps());
  });
  window.addEventListener('ep:stop-nav', () => live.stop());
}
