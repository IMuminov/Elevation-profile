// The total climb of every route found, for comparing them (src/routing/decide.ts). The selected route's comes from
// its profile; the others are measured one at a time once that profile is ready (instant for a route that came with
// its heights, as the truck router's do; otherwise the same height tiles the chart uses). Builder injectable for tests.
import type { Store } from '../state/store';
import type { Route } from '../types';
import { buildProfile } from './buildProfile';

export interface RouteClimbs {
  /** Total climb (m) by route index; null until measured (or when it could not be). */
  get(index: number): number | null;
  subscribe(fn: () => void): () => void;
}

export function createRouteClimbs(store: Store, build: typeof buildProfile = buildProfile): RouteClimbs {
  const known = new WeakMap<Route, number>();
  const subs = new Set<() => void>();
  const emit = (): void => { for (const f of [...subs]) f(); };
  let ctl: AbortController | null = null;
  // a new set of routes starts a new round; a round still running for older routes stops at its next step
  let gen = 0;
  let runningGen = -1;

  const takeProfile = (): void => {
    const s = store.get();
    const active = s.routes[s.activeRouteIndex];
    if (active && s.profile && s.profileStatus === 'ready' && !known.has(active)) {
      known.set(active, s.profile.stats.ascent);
      emit();
    }
  };

  const measureRest = async (): Promise<void> => {
    if (runningGen === gen) return;
    const g = (runningGen = gen);
    try {
      for (;;) {
        if (g !== gen) return;
        const s = store.get();
        // the selected route first (its chart), then the others, only while more than one route is offered
        if (s.routes.length < 2 || s.profileStatus !== 'ready') return;
        const next = s.routes.find((r) => !known.has(r));
        if (!next) return;
        const c = (ctl = new AbortController());
        try {
          const p = await build(next, { signal: c.signal, smoothing: s.smoothing });
          if (g !== gen) return;
          known.set(next, p.stats.ascent);
          emit();
        } catch {
          if (c.signal.aborted || g !== gen) return;
          known.set(next, NaN); // not measurable: shown as unknown, not tried again
          emit();
        }
      }
    } finally {
      if (runningGen === g) runningGen = -1;
    }
  };

  store.subscribe(['routes'], () => {
    gen++;
    ctl?.abort();
    ctl = null;
  });
  store.subscribe(['routes', 'activeRouteIndex', 'profile', 'profileStatus'], () => {
    takeProfile();
    void measureRest();
  });
  takeProfile();

  return {
    get: (i) => {
      const r = store.get().routes[i];
      const v = r ? known.get(r) : undefined;
      return v === undefined || Number.isNaN(v) ? null : v;
    },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
