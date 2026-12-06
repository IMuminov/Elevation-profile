interface WakeLockSentinelLike {
  release(): Promise<void>;
}
interface WakeLockNav {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> };
}

/** Keeps the screen on while active; re-acquires after tab visibility changes. Returns a release function. */
export function acquireWakeLock(): () => void {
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
