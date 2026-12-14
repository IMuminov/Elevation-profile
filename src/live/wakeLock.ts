import { call, has, isNative } from '../native/bridge';

interface WakeLockSentinelLike {
  release(): Promise<void>;
}
interface WakeLockNav {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
}

/** The part of the native bridge the wake lock uses (injectable for tests). */
export interface KeepAwakeBridge {
  isNative(): boolean;
  has(method: string): Promise<boolean>;
  call(method: string, params: Record<string, unknown>): Promise<unknown>;
}
const appBridge: KeepAwakeBridge = { isNative, has, call: (m, p) => call(m, p) };

/** The browser's Screen Wake Lock: re-acquired when the tab becomes visible again. Returns a release function. */
function browserWakeLock(): () => void {
  const nav = navigator as Navigator & WakeLockNav;
  if (!nav.wakeLock) return () => {};
  let sentinel: WakeLockSentinelLike | null = null;
  let active = true;
  const request = async () => {
    try {
      sentinel = (await nav.wakeLock?.request('screen')) ?? null;
    } catch {
      sentinel = null; // denied/unsupported — ignore
    }
  };
  const onVis = () => {
    if (active && document.visibilityState === 'visible') void request();
  };
  document.addEventListener('visibilitychange', onVis);
  void request();
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', onVis);
    void sentinel?.release().catch(() => {});
    sentinel = null;
  };
}

/**
 * Keeps the screen on while active. In the Android app that supports it, the app does it (`screen.keepAwake`);
 * otherwise the browser's Screen Wake Lock. Returns a release function.
 */
export function acquireWakeLock(bridge: KeepAwakeBridge = appBridge): () => void {
  if (!bridge.isNative()) return browserWakeLock();
  let released = false;
  let releaseFallback: (() => void) | null = null;
  let usedNative = false;
  void bridge.has('screen.keepAwake').then((ok) => {
    if (released) return;
    if (ok) {
      usedNative = true;
      void bridge.call('screen.keepAwake', { on: true }).catch(() => {});
    } else releaseFallback = browserWakeLock();
  });
  return () => {
    released = true;
    if (usedNative) void bridge.call('screen.keepAwake', { on: false }).catch(() => {});
    releaseFallback?.();
  };
}
