// "A new version of the app is ready" (Phase 17): checked after start and when the app comes back to the front, only
// inside the Android app. Looks like the website's own update toast; never two at once (the website's wins, pwa.ts).
import { NATIVE_APP } from '../config';
import { h } from '../ui/dom';
import { toast } from '../ui/toast';
import { isNative } from './bridge';
import { checkForUpdate, installUpdate, type AppRelease } from './appUpdate';

let dismissed = 0; // the versionCode the owner said "not now" to, for this session

const fail = (m: string): void => { toast(m, { type: 'error' }); };

/** Shows the notice for `r` (unless one is up, or the website's update toast is). */
export function showUpdateNotice(r: AppRelease): void {
  if (document.querySelector('.toast-update')) return;
  const el = toast('', { timeoutMs: 0 });
  el.classList.add('toast-update', 'toast-app-update');
  el.replaceChildren(
    h('span', { class: 'toast-text' }, 'A new version of the app is ready'),
    h('button', { type: 'button', class: 'toast-action', onclick: () => { el.remove(); toast('Downloading the update…', { type: 'info' }); void installUpdate(r, fail); } }, 'Update'),
    h('button', { type: 'button', class: 'toast-close', 'aria-label': 'Not now', onclick: () => { dismissed = r.versionCode; el.remove(); } }, '×'),
  );
}

async function check(): Promise<void> {
  const c = await checkForUpdate();
  if (c?.newer && c.latest && c.latest.versionCode !== dismissed) showUpdateNotice(c.latest);
}

/** Pull to refresh: looks for a newer app now (inside the Android app only) and shows the notice if there is one. */
export async function checkAppNow(): Promise<void> {
  if (isNative()) await check().catch(() => undefined);
}

/** Starts the checks (once). Nothing in a browser. */
export function startUpdateNotice(): void {
  if (!isNative()) return;
  window.setTimeout(() => { void check().catch(() => undefined); }, NATIVE_APP.updateStartDelayMs);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check().catch(() => undefined);
  });
}
