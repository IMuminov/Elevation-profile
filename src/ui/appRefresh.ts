// What "refresh" means for the whole app (pull to refresh on any page): main.ts registers it once, the pages only call it.
let hook: (() => Promise<void>) | null = null;
let running: Promise<void> | null = null;

export function setAppRefresh(fn: () => Promise<void>): void {
  hook = fn;
}

/** Runs the registered refresh (one at a time); resolves when it is done, never rejects. */
export function refreshApp(): Promise<void> {
  if (!hook) return Promise.resolve();
  return (running ??= hook().catch(() => undefined).finally(() => { running = null; }));
}
