// One visit to the Driving habits screen: worked out when the screen opens, again after the numbers or choices change,
// and dropped when the screen is left. Nothing of it is stored.
import type { InputParts } from '../driver/appInput';
import type { DrivingView } from '../driver/view';

export interface Snapshot { view: DrivingView; parts: InputParts }
export type State = { phase: 'loading' } | { phase: 'error' } | ({ phase: 'ready' } & Snapshot);

export interface Session {
  state(): State;
  /** Works it out (again). */ refresh(): void;
  /** Drops the results and stops what is running. */ close(): void;
}

export interface SessionDeps {
  gather(): Promise<InputParts>;
  run(parts: InputParts, signal: AbortSignal): Promise<DrivingView>;
  changed(): void;
}

export function createSession(deps: SessionDeps): Session {
  let state: State = { phase: 'loading' };
  let running: AbortController | null = null;
  const set = (s: State): void => { state = s; deps.changed(); };
  return {
    state: () => state,
    refresh() {
      running?.abort();
      const c = (running = new AbortController());
      set({ phase: 'loading' });
      void deps.gather().then(async (parts) => {
        if (c.signal.aborted) return;
        const view = await deps.run(parts, c.signal);
        if (!c.signal.aborted) set({ phase: 'ready', view, parts });
      }).catch(() => { if (!c.signal.aborted) set({ phase: 'error' }); });
    },
    close() { running?.abort(); running = null; state = { phase: 'loading' }; },
  };
}
