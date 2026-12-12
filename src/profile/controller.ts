import { MISSING_DATA_WARN_FRACTION } from '../config';
import type { Store } from '../state/store';
import { announce } from '../ui/announce';
import { formatElevation } from '../util/units';
import { toast } from '../ui/toast';
import { buildProfile } from './buildProfile';
import type { Route } from '../types';

export interface ProfileController {
  cancel(): void;
  /**
   * The next store change puts `route` and its already built profile in together (the automatic reroute while driving):
   * do not rebuild it, and drop any build in progress.
   */
  expect(route: Route): void;
}

export function startProfileController(
  store: Store,
  build: typeof buildProfile = buildProfile,
): ProfileController {
  let ctl: AbortController | null = null;
  let seq = 0;
  // the profile depends only on the active route and smoothing: an added candidate route must not rebuild it
  let built: { route: unknown; smoothing: unknown } | null = null;
  const run = async () => {
    const route = store.get().routes[store.get().activeRouteIndex];
    const smoothing = store.get().smoothing;
    if (route && built && built.route === route && built.smoothing === smoothing) return;
    built = route ? { route, smoothing } : null;
    ctl?.abort();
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
      built = null;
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
      built = null;
      ctl?.abort();
      seq++;
      store.set({ profileStatus: 'idle', profileProgress: 0 });
    },
    expect: (route) => {
      ctl?.abort();
      seq++;
      built = { route, smoothing: store.get().smoothing };
    },
  };
}
