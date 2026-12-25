// The Elevation view's card, beside or under the chart: four figures (total climb, total descent, highest point,
// steepest grade) and the steep grades in the order they are driven. A grade or a place is one tap: the chart zooms to
// it and the map fits it.
import type { HillForecast } from '../truck/simulation/hills';
import { elevationFigures, gradeRows } from '../profile/gradeList';
import type { Store } from '../state/store';
import type { Forecast } from '../truck/ui/forecast';
import { h } from './dom';
import { icon } from './icons';
import { NEEDS_ROUTE, planRoute } from './modeBox';

export interface ElevationCardDeps {
  store: Store;
  showStretch(startD: number, endD: number): void;
  showPoint(d: number): void;
}

export interface ElevationCard {
  el: HTMLElement;
  /** The truck model's hills (fuel and lowest speed on each climb), once its chunk is loaded. */
  attachForecast(f: Forecast): void;
}

export function createElevationCard(deps: ElevationCardDeps): ElevationCard {
  const { store } = deps;
  const figures = h('div', { class: 'ec-figs' });
  const title = h('h2', { class: 'ec-title' }, 'Steep grades');
  const list = h('div', { class: 'ec-list' });
  const note = h('p', { class: 'ec-note', hidden: true });
  // no route yet: one line and the way forward; a route whose heights are still being read says so
  const emptyText = h('p', null, NEEDS_ROUTE);
  const emptyBtn = h('button', { type: 'button', class: 'rp-btn primary', onclick: () => planRoute(store) }, icon('route', 18), 'Plan a route');
  const empty = h('div', { class: 'ec-empty', hidden: true }, emptyText, emptyBtn);
  const content = h('div', { class: 'ec-content' }, figures, title, list, note);
  const el = h('section', { class: 'elev-card', 'aria-label': 'Elevation' }, empty, content);
  let forecast: Forecast | null = null;

  /** The model's hills, only when its terrain covers the whole route well: else the profile's own steep sections. */
  const hills = (): readonly HillForecast[] | null => {
    const f = forecast?.get();
    const p = store.get().profile;
    if (!f || !p || f.status !== 'ready' || !f.reference?.complete) return null;
    const cov = f.reference.sim.coverage;
    if ((p.missingFraction ?? 0) > 0 || cov.lowQualityM > 0 || cov.terrainUsableFraction < 1) return null;
    return f.hills ?? null;
  };

  const render = () => {
    const s = store.get();
    const p = s.profileStatus === 'ready' ? s.profile : null;
    content.hidden = !p;
    empty.hidden = !!p;
    if (!p) {
      const none = s.routes.length === 0 && s.routeStatus !== 'loading';
      emptyText.textContent = none ? NEEDS_ROUTE : s.profileStatus === 'error' ? 'The heights along this route could not be read.' : 'Reading the heights along the route…';
      emptyBtn.hidden = !none;
      return;
    }
    figures.replaceChildren(...elevationFigures(p, s.units).map((f) => {
      const inner = [h('span', { class: 'ec-fig-l' }, f.label), h('span', { class: 'ec-fig-v' }, f.value), f.sub ? h('span', { class: 'ec-fig-s' }, f.sub) : null];
      const at = f.at;
      return at === undefined
        ? h('div', { class: 'ec-fig' }, ...inner)
        : h('button', { type: 'button', class: 'ec-fig', title: 'Show on the chart and the map', onclick: () => deps.showPoint(at) }, ...inner);
    }));
    const rows = gradeRows(p, s.units, hills());
    title.textContent = rows.length ? `Steep grades (${rows.length})` : 'Steep grades';
    list.replaceChildren(...rows.map((r) =>
      h('button', { type: 'button', class: 'ec-row', 'data-dir': r.up ? 'up' : 'down', onclick: () => deps.showStretch(r.startD, r.endD) },
        h('span', { class: 'ec-row-mark', 'aria-hidden': 'true' }, r.up ? '▲' : '▼'),
        h('span', { class: 'ec-row-text' }, h('span', { class: 'ec-row-title' }, r.title), h('span', { class: 'ec-row-sub' }, r.detail)),
        h('span', { class: 'ec-row-where' }, r.where),
        h('span', { class: 'ec-row-chev' }, icon('chevronRight', 16)))));
    list.hidden = rows.length === 0;
    note.hidden = rows.length > 0;
    note.textContent = rows.length ? '' : 'No long steep grades on this route.';
  };
  store.subscribe(['profile', 'profileStatus', 'units', 'routes', 'routeStatus'], render);
  render();
  return {
    el,
    attachForecast(f) {
      if (forecast === f) return;
      forecast = f;
      f.subscribe(render);
      render();
    },
  };
}
