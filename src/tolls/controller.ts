import type { Store } from '../state/store';
import type { Route } from '../types';
import { toast } from '../ui/toast';
import { bbox } from '../util/geo';
import { leaveTs } from './leave';
import { createTariffLoader, type TariffLoader } from './load';
import { checkTollFree, matchTolls, type RouteTolls } from './match';
import type { TollFree, TollStore } from './state';

const unionBbox = (routes: Route[]): [number, number, number, number] =>
  routes.map((r) => bbox(r.coordinates)).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

/**
 * Prices every candidate route once its geometry exists. Tariffs load lazily for the routes' area only.
 * A failure leaves the route, elevation profile and live driving untouched: the comparison just says so.
 */
export function startTollController(store: Store, tolls: TollStore, loader: TariffLoader = createTariffLoader()): void {
  let seq = 0;
  let ctl: AbortController | null = null;
  const run = async () => {
    const mine = ++seq;
    ctl?.abort();
    const routes = store.get().routes;
    if (!routes.length || store.get().routeStatus === 'error') {
      tolls.set({ status: 'idle', results: [], free: [] });
      return;
    }
    if (routes.every((r) => r.tollRuns === undefined)) {
      tolls.set({ status: 'ready', results: routes.map(() => null), free: routes.map(() => null) });
      return;
    }
    const c = (ctl = new AbortController());
    tolls.set({ status: 'loading' });
    try {
      const { facilities, covered } = await loader.forBbox(unionBbox(routes), c.signal);
      if (mine !== seq) return;
      const { settings } = tolls.get();
      const options = { ...settings, departure: leaveTs(settings.departure, Date.now()) };
      const results: Array<RouteTolls | null> = [];
      const free: Array<TollFree | null> = [];
      for (const r of routes) {
        if (!r.tollRuns) {
          results.push(null);
          free.push(null);
          continue;
        }
        results.push(matchTolls({ coords: r.coordinates, runs: r.tollRuns, facilities, options, duration: r.duration }));
        if (r.tollRuns.length === 0) {
          const chk = checkTollFree(r.coordinates, facilities);
          free.push({ ...chk, checked: covered });
        } else free.push(null);
      }
      tolls.set({ status: 'ready', results, free });
    } catch (err) {
      if (mine !== seq || c.signal.aborted) return;
      console.warn('toll pricing failed', err);
      tolls.set({ status: 'error', results: routes.map(() => null), free: routes.map(() => null) });
      toast('Toll prices unavailable — route and elevation are unaffected', { type: 'info' });
    }
  };
  store.subscribe(['routes'], () => void run());
  let lastSettings = tolls.get().settings;
  tolls.subscribe((s) => {
    if (s.settings !== lastSettings) {
      lastSettings = s.settings;
      void run();
    }
  });
}
