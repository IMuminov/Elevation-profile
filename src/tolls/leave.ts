// When the planned trip starts, for everything worked out from it (weather, arrival, tolls by the hour, fuel). The time
// itself is a toll setting (src/tolls/state.ts), set on the Route card (src/ui/leaveTime.ts); null, or a time that has
// passed, means now.
import type { TollStore } from './state';

export interface LeaveSource {
  /** The time set (ms), or null for now. */
  get(): number | null;
  /** Told only when the time changes. */
  subscribe(fn: () => void): () => void;
}

/** When the trip starts: the time set, never earlier than now. */
export const leaveTs = (departure: number | null, now: number): number => Math.max(departure ?? now, now);

export function leaveSource(tolls: Pick<TollStore, 'get' | 'subscribe'>): LeaveSource {
  return {
    get: () => tolls.get().settings.departure,
    subscribe(fn) {
      let last = tolls.get().settings.departure;
      return tolls.subscribe((t) => {
        if (t.settings.departure === last) return;
        last = t.settings.departure;
        fn();
      });
    },
  };
}
