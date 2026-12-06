import { MISSING_DATA_WARN_FRACTION } from '../config';
import type { Store } from '../state/store';
import { announce } from '../ui/announce';
import { formatElevation } from '../util/units';
import { toast } from '../ui/toast';
import { buildProfile } from './buildProfile';

export function startProfileController(
  store: Store,
  build: typeof buildProfile = buildProfile,
): { cancel(): void } {
  let ctl: AbortController | null = null;
  let seq = 0;
  const run = async () => {
    ctl?.abort();
    const route = store.get().routes[store.get().activeRouteIndex];
    if (!route) {
      store.set({ profile: null, profileStatus: 'idle', profileProgress: 0 });
      return;
    }
    const mine = ++seq;
    const c = (ctl = new AbortController());
    store.set({ profileStatus: 'loading', profileProgress: 0, profile: null });
    try {
      const profile = await build(route, {
        signal: c.signal,
        smoothing: store.get().smoothing,
        onProgress: (f) => {
          if (mine === seq) store.set({ profileProgress: f });
        },
      });
      if (mine !== seq) return;
      store.set({ profile, profileStatus: 'ready', profileProgress: 1 });
      if ((profile.missingFraction ?? 0) > MISSING_DATA_WARN_FRACTION) {
        toast(
          `Elevation data missing for ${Math.round((profile.missingFraction ?? 0) * 100)} % of the route`,
          { type: 'error' },
        );
      }
      announce(`Profile ready: total climb ${formatElevation(profile.stats.ascent, store.get().units)}`);
    } catch (err) {
      if (mine !== seq || c.signal.aborted) return;
      console.warn('profile failed', err);
      store.set({ profileStatus: 'error', profile: null });
      toast(
        err instanceof Error && /No elevation data/.test(err.message)
          ? err.message
          : 'Could not load elevation data for this route',
        { type: 'error' },
      );
    }
  };
  store.subscribe(['routes', 'activeRouteIndex', 'smoothing'], () => void run());
  return {
    cancel: () => {
      ctl?.abort();
      seq++;
      store.set({ profileStatus: 'idle', profileProgress: 0 });
    },
  };
}
