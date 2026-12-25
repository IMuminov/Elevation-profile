// Logging out: the saved login goes, and so do the offline copy and (after asking) the changes not sent yet.
import { eraseHabitData } from '../driver/erase';
import { saveAuth } from '../loads/auth';
import { h } from '../ui/dom';
import { openSheet } from '../ui/sheet';
import { loadsCopy, sharedOutbox } from './shared';

const confirmSheet = (count: number): Promise<boolean> => new Promise((resolve) => {
  let answered = false;
  const answer = (v: boolean): void => { if (!answered) { answered = true; resolve(v); } sheet.close(); };
  const sheet = openSheet({
    title: 'Log out?',
    onClose: () => { if (!answered) { answered = true; resolve(false); } },
    content: h('div', { class: 'ns-demo-actions' },
      h('p', null, `${count} change${count === 1 ? ' was' : 's were'} not sent yet. Log out anyway?`),
      h('button', { type: 'button', class: 'ns-btn ns-btn-primary', onclick: () => answer(true) }, 'Log out anyway'),
      h('button', { type: 'button', class: 'ns-btn', onclick: () => answer(false) }, 'Stay logged in')),
  });
});

/** Logs out. Returns false when the person stayed logged in. */
export async function logOut(): Promise<boolean> {
  const outbox = sharedOutbox();
  await outbox.load();
  const n = outbox.changes().length;
  if (n > 0 && !(await confirmSheet(n))) return false;
  saveAuth(null);
  eraseHabitData();
  await outbox.clear();
  await loadsCopy.clear().catch(() => undefined);
  return true;
}
