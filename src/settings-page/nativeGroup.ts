// Settings → Trip recorder (top list) and App version (second list): only inside the Android app.
import { call, isNative, nativeInfo, has } from '../native/bridge';
import { canUpdate, checkForUpdate, installState, installUpdate, onInstallState, type UpdateCheck } from '../native/appUpdate';
import { loadAuth } from '../loads/auth';
import { row } from '../ui/listRow';
import { toast } from '../ui/toast';

export interface RecorderStatus {
  running: boolean;
  recording: boolean;
  pendingRows: number;
}

/** "Recording", "Waiting" (the service runs, no GPS recording now) or "Stopped", plus the rows not sent yet. */
export function recorderSubtitle(s: RecorderStatus): string {
  const state = s.recording ? 'Recording' : s.running ? 'Waiting' : 'Stopped';
  if (s.pendingRows > 0) return `${state} · ${s.pendingRows.toLocaleString('en-US')} row${s.pendingRows === 1 ? '' : 's'} not sent yet`;
  return state;
}

/** "0.5.41 · up to date" / "0.5.41 · 0.5.44 is ready" / "Downloading…" (the version alone when not checked). */
export function versionSubtitle(versionName: string, check: UpdateCheck | null, downloading: boolean): string {
  if (downloading) return 'Downloading…';
  if (!check) return versionName;
  return check.newer && check.latest ? `${versionName} · ${check.latest.versionName} is ready` : `${versionName} · up to date`;
}

/** Null in a browser. */
export function createNativeRows(): { recorder: HTMLElement; version: HTMLElement; refresh(): void } | null {
  if (!isNative()) return null;
  const recorder = row({
    title: 'Trip recorder',
    subtitle: 'Checking…',
    icon: 'play', tint: 'green',
    onClick: () => {
      call('recorder.open').catch(() => toast('Could not open the recorder', { type: 'error' }));
    },
  });
  let last: UpdateCheck | null = null;
  let versionName = '…';
  const fail = (m: string): void => { toast(m, { type: 'error' }); };
  const version = row({ title: 'App version', subtitle: '…', icon: 'settings', tint: 'grey', onClick: () => { void tapVersion(); } });
  recorder.dataset.setting = 'recorder';
  version.dataset.setting = 'version';
  const paintVersion = (): void => {
    const busy = installState() === 'downloading';
    setText(version, '.ns-row-sub', versionSubtitle(versionName, last, busy));
    (version as HTMLButtonElement).disabled = busy;
  };
  onInstallState(() => { if (version.isConnected) paintVersion(); });
  // tap: check now; a newer build starts the same Update as the notice
  async function tapVersion(): Promise<void> {
    if (installState() === 'downloading') return;
    if (!loadAuth()) { toast('Log in first (Settings → Account), then check for app updates.', { type: 'info' }); return; }
    if (!(await canUpdate())) { toast('This app version cannot update itself. Install the newest one from GitHub Releases once.', { type: 'info' }); return; }
    setText(version, '.ns-row-sub', 'Checking…');
    const c = await checkForUpdate(true);
    if (c) last = c;
    paintVersion();
    if (!c) { toast('Could not check for updates. Check the signal and try again.', { type: 'error' }); return; }
    if (c.newer && c.latest) { toast('Downloading the update…', { type: 'info' }); void installUpdate(c.latest, fail); }
    else toast('The app is up to date.', { type: 'info' });
  }
  const setText = (r: HTMLElement, sel: string, text: string): void => {
    const e = r.querySelector(sel);
    if (e) e.textContent = text;
  };
  const refresh = (): void => {
    void (async () => {
      try {
        if (await has('recorder.status')) setText(recorder, '.ns-row-sub', recorderSubtitle(await call<RecorderStatus>('recorder.status')));
        else setText(recorder, '.ns-row-sub', 'Open the recorder');
      } catch {
        setText(recorder, '.ns-row-sub', 'The recorder did not answer');
      }
      const info = await nativeInfo();
      versionName = info?.versionName ?? 'unknown';
      paintVersion();
      const c = await checkForUpdate().catch(() => null); // at most every few hours unless tapped
      if (c) { last = c; paintVersion(); }
    })();
  };
  refresh();
  return { recorder, version, refresh };
}
