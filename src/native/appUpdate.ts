// Updates of the Android app itself (elevation-android PLAN §10): the bot keeps the newest builds; inside the app the
// page compares the bot's latest with the installed version and asks the app to install it. The app checks everything
// again (its own server only, newer only, same signing key) before Android's own "Install?" screen.
// In a browser, or in an app too old for `app.installUpdate`, nothing here does anything.
import { LOADS, NATIVE_APP } from '../config';
import { authHeader, loadAuth, type LoadsAuth } from '../loads/auth';
import { fetchResponse, HttpError } from '../util/http';
import { call, has, isNative, nativeInfo, onEvent } from './bridge';

export interface AppRelease { versionCode: number; versionName: string; sha256: string; size: number }

/** A newer build is waiting. Pure. */
export const needsUpdate = (installed: number, latest: { versionCode: number } | null): boolean =>
  latest !== null && latest.versionCode > installed;

/** Time to ask the bot again (never checked, long enough ago, or a clock that went back). Pure. */
export const shouldCheck = (lastCheckedAt: number | null, now: number): boolean =>
  lastCheckedAt === null || now < lastCheckedAt || now - lastCheckedAt >= NATIVE_APP.updateCheckEveryMs;

/** The bot's `GET /api/app/latest` record, or null when it is not one. Pure. */
export function parseRelease(body: unknown): AppRelease | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  const code = b.versionCode, name = b.versionName, sha = b.sha256, size = b.size;
  if (typeof code !== 'number' || !Number.isInteger(code) || code < 101) return null;
  if (typeof name !== 'string' || !/^[0-9A-Za-z.-]{1,32}$/.test(name)) return null;
  if (typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) return null;
  return { versionCode: code, versionName: name, sha256: sha, size: typeof size === 'number' ? size : 0 };
}

/** What `app.installUpdate` is sent. Pure. */
export const updateRequest = (r: AppRelease, auth: LoadsAuth): { url: string; authorization: string; sha256: string; versionCode: number } =>
  ({ url: `${LOADS.api}/app/apk/${r.versionCode}`, authorization: authHeader(auth), sha256: r.sha256, versionCode: r.versionCode });

/** The app can update itself here: inside the app, an APK that has app.installUpdate, and logged in. */
export async function canUpdate(): Promise<boolean> {
  return isNative() && loadAuth() !== null && (await has('app.installUpdate'));
}

function lastChecked(): number | null {
  try { const n = Number(localStorage.getItem(NATIVE_APP.updateCheckedKey)); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; }
}
function markChecked(now: number): void {
  try { localStorage.setItem(NATIVE_APP.updateCheckedKey, String(now)); } catch { /* storage unavailable */ }
}

export interface UpdateCheck { installed: number; latest: AppRelease | null; newer: boolean }

/**
 * Asks the bot for its latest build. Null when there is nothing to do (a browser, an old app, logged out, checked
 * recently and up to date, or the bot could not be reached: all silent). The time is kept only when nothing newer was
 * found, so a waiting update is offered again at the next start.
 */
export async function checkForUpdate(force = false, now = Date.now()): Promise<UpdateCheck | null> {
  if (!(await canUpdate())) return null;
  if (!force && !shouldCheck(lastChecked(), now)) return null;
  const auth = loadAuth();
  const info = await nativeInfo();
  if (!auth || !info) return null;
  let latest: AppRelease | null = null;
  try {
    const res = await fetchResponse(`${LOADS.api}/app/latest`, { timeoutMs: LOADS.requestTimeoutMs, headers: { Authorization: authHeader(auth) } });
    latest = parseRelease(await res.json() as unknown);
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) return null; // 404: no build uploaded yet (or an older bot)
  }
  const newer = needsUpdate(info.versionCode, latest);
  if (!newer) markChecked(now);
  return { installed: info.versionCode, latest, newer };
}

// ---- installing ----
export type InstallState = 'idle' | 'downloading';
let state: InstallState = 'idle';
let timer: ReturnType<typeof setTimeout> | null = null;
const subs = new Set<(s: InstallState) => void>();
let listening = false;
let report: (message: string) => void = () => undefined;

const setState = (s: InstallState): void => {
  state = s;
  if (timer) { clearTimeout(timer); timer = null; }
  subs.forEach((fn) => fn(s));
};

export const installState = (): InstallState => state;
export function onInstallState(fn: (s: InstallState) => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; }

/**
 * Asks the app to download and install `r`. The app answers at once; Android's prompt (`update.prompt`) or a failure
 * (`update.failed { message }`) follows. `fail` shows a failure to the owner (a toast).
 */
export async function installUpdate(r: AppRelease, fail: (message: string) => void): Promise<void> {
  report = fail;
  if (!listening) {
    listening = true;
    onEvent('update.prompt', () => setState('idle'));
    onEvent('update.failed', (data) => {
      setState('idle');
      const m = typeof data === 'object' && data !== null ? (data as { message?: unknown }).message : null;
      report(typeof m === 'string' && m ? m : 'The update could not be installed. Try again.');
    });
  }
  if (state === 'downloading') return;
  const auth = loadAuth();
  if (!auth) { fail('Log in first, then try the update again.'); return; }
  setState('downloading');
  try {
    await call('app.installUpdate', updateRequest(r, auth), NATIVE_APP.updateTimeoutMs);
    timer = setTimeout(() => { if (state === 'downloading') { setState('idle'); fail('The update did not finish. Try again.'); } }, NATIVE_APP.updateTimeoutMs);
  } catch (e) {
    setState('idle');
    fail(e instanceof Error && e.message ? e.message : 'The update could not be started.');
  }
}
