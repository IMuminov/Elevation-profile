// Refreshes when opened or returning to the foreground, then polls while visible. The last good data stays on screen
// when a refresh fails. Timers, visibility and the clock are injectable so this is unit-testable.
export interface RefreshState<T> {
  data: T | null;
  /** Time of the last successful refresh. */
  at: number | null;
  loading: boolean;
  error: string | null;
}

export interface RefreshDeps<T> {
  load(signal: AbortSignal): Promise<T>;
  pollMs: number;
  minGapMs: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
  isVisible?: () => boolean;
  onVisibility?: (fn: () => void) => () => void;
}

export interface Refresher<T> {
  get(): RefreshState<T>;
  subscribe(fn: (s: RefreshState<T>) => void): () => void;
  start(): void;
  stop(): void;
  refresh(force?: boolean): Promise<void>;
  /** Drop data (e.g. the period changed) and load again. */
  reset(): Promise<void>;
}

export function createRefresher<T>(deps: RefreshDeps<T>): Refresher<T> {
  const now = deps.now ?? Date.now;
  const setT = deps.setTimer ?? ((fn, ms) => window.setTimeout(fn, ms));
  const clrT = deps.clearTimer ?? ((id) => window.clearTimeout(id));
  const visible = deps.isVisible ?? (() => document.visibilityState === 'visible');
  const onVis = deps.onVisibility ?? ((fn) => { document.addEventListener('visibilitychange', fn); return () => document.removeEventListener('visibilitychange', fn); });
  let state: RefreshState<T> = { data: null, at: null, loading: false, error: null };
  const subs = new Set<(s: RefreshState<T>) => void>();
  let timer: number | null = null;
  let ctl: AbortController | null = null;
  let running = false;
  let unVis: (() => void) | null = null;
  let generation = 0;

  const emit = (next: Partial<RefreshState<T>>): void => { state = { ...state, ...next }; for (const f of [...subs]) f(state); };
  const arm = (): void => {
    if (timer !== null) clrT(timer);
    timer = running && visible() ? setT(() => { timer = null; void refresh(true); }, deps.pollMs) : null;
  };

  async function refresh(force = false): Promise<void> {
    if (!force && state.at !== null && now() - state.at < deps.minGapMs) return;
    ctl?.abort();
    const mine = ++generation;
    ctl = new AbortController();
    emit({ loading: true });
    try {
      const data = await deps.load(ctl.signal);
      if (mine !== generation) return; // a newer request superseded this one
      emit({ data, at: now(), loading: false, error: null });
    } catch (e) {
      if (mine !== generation || ctl.signal.aborted) return;
      emit({ loading: false, error: e instanceof Error ? e.message : 'Could not refresh' }); // data and `at` are kept
    }
    arm();
  }

  return {
    get: () => state,
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn); },
    start() {
      if (running) return;
      running = true;
      unVis = onVis(() => { if (visible()) void refresh(); else if (timer !== null) { clrT(timer); timer = null; } });
      void refresh(true);
    },
    stop() {
      running = false;
      generation++;
      ctl?.abort();
      if (timer !== null) clrT(timer);
      timer = null;
      unVis?.();
      unVis = null;
      emit({ loading: false });
    },
    refresh,
    async reset() { state = { data: null, at: null, loading: false, error: null }; for (const f of [...subs]) f(state); await refresh(true); },
  };
}
