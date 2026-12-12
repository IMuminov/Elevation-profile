// "Live load's route, loaded for you": shown above the stops card while the route on the map is a load that is live now.
import { LOADS_UI } from '../config';
import type { Load } from '../loads/api';
import { isLive } from '../loads/live';
import type { Store } from '../state/store';
import { h } from './dom';

export interface LiveLoadBannerDeps {
  store: Store;
  loads(): Promise<Load[]>;
  /** Back to the load on the Money page. */
  showLoads(): void;
  now?(): number;
}

export function createLiveLoadBanner(deps: LiveLoadBannerDeps): HTMLElement {
  const { store } = deps;
  const link = h('a', { class: 'llb-link', href: '?tab=money', onclick: (e: Event) => { e.preventDefault(); deps.showLoads(); } }, 'Load');
  const root = h('div', { class: 'live-load-banner', hidden: true },
    h('span', { class: 'load-live' }, h('span', { class: 'load-live-dot', 'aria-hidden': 'true' }), 'LIVE'),
    h('span', { class: 'llb-text' }, "Live load's route, loaded for you"), link);
  let seq = 0;
  const check = async (): Promise<void> => {
    const src = store.get().routeSource;
    const mine = ++seq;
    if (src.kind !== 'load') { root.hidden = true; return; }
    const load = (await deps.loads().catch(() => [])).find((l) => l.id === src.loadId);
    if (mine === seq) root.hidden = !(load && isLive(load, (deps.now ?? Date.now)()));
  };
  store.subscribe(['routeSource'], () => void check());
  window.setInterval(() => void check(), LOADS_UI.liveTickMs);
  void check();
  return root;
}
