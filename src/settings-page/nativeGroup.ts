// Settings → "This phone": only inside the Android app (the recorder and the app's version).
import { call, isNative, nativeInfo, has } from '../native/bridge';
import { row, rowGroup } from '../ui/listRow';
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

/** Null in a browser. */
export function createNativeGroup(): { el: HTMLElement; refresh(): void } | null {
  if (!isNative()) return null;
  const recorder = row({
    title: 'Trip recorder',
    subtitle: 'Checking…',
    icon: 'gauge',
    onClick: () => {
      call('recorder.open').catch(() => toast('Could not open the recorder', { type: 'error' }));
    },
  });
  const version = row({ title: 'App version', value: '…', icon: 'settings' });
  const el = rowGroup([recorder, version], { heading: 'This phone' });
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
      setText(version, '.ns-row-v1', info?.versionName ?? 'unknown');
    })();
  };
  refresh();
  return { el, refresh };
}
