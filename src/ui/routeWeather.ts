// Weather on each route, side by side: the line under each route in Compare routes (the worst on the way, or clear),
// and the sheet with one column per route: its worst, how much of each hazard, the temperatures, and the places along
// it with the time the truck is there and the forecast for that hour. Leaving at the planned departure or now.
import type { Store } from '../state/store';
import { formatTempShort } from '../util/units';
import { chipOf } from '../weather/heroPick';
import { placeName } from '../weather/hazardSummary';
import { skyText, type Hazard } from '../weather/routeForecast';
import type { RouteWeatherRow } from '../weather/routeForecastService';
import { dayClock } from '../weather/routesCompare';
import type { RouteWeather, WeatherCompareState } from '../weather/compareService';
import { h } from './dom';
import { icon, type IconName } from './icons';

const ICON: Record<Hazard, IconName> = { ice: 'alert', storm: 'alert', snow: 'snow', wind: 'wind', fog: 'fog', 'heavy-rain': 'rain' };

const iconOf = (w: RouteWeather): IconName => (w.summary.worst ? ICON[w.summary.worst.hazard] : w.summary.covered ? 'sun' : 'clock');

/** The line under a route in Compare routes; null before the first forecast. */
export function weatherLine(w: RouteWeather | undefined): HTMLElement | null {
  if (!w) return null;
  return h('span', { class: 'rc-route-wx', 'data-hazard': w.summary.worst?.hazard ?? (w.summary.covered ? 'clear' : 'none') }, icon(iconOf(w), 16), h('span', null, w.summary.headline));
}

/** "Leaving now" or "Leaving Tue 10:00". */
export function leavingText(st: WeatherCompareState, now: number): string {
  return st.leaveTs - now < 10 * 60_000 ? 'Leaving now' : `Leaving ${dayClock(st.leaveTs, null)}`;
}

function placeRow(r: RouteWeatherRow): HTMLElement {
  const chip = chipOf(r);
  const x = r.hour;
  return h('li', { class: 'wx-place', 'data-hazard': chip?.hazard ?? '' },
    h('span', { class: 'wx-place-time' }, dayClock(r.cp.arriveTs, r.timezone)),
    h('span', { class: 'wx-place-name' }, placeName(r)),
    h('span', { class: 'wx-place-wx' },
      x?.tempC != null ? h('strong', null, formatTempShort(x.tempC)) : null,
      chip ? h('span', { class: 'wx-chip' }, chip.text) : h('span', null, x ? skyText(x) : 'Beyond the forecast')));
}

export interface WeatherSheetRoute {
  title: string;
  facts: string;
}

/** The sheet's content: one column per route, the selected one first marked. */
export function weatherSheetContent(st: WeatherCompareState, store: Store, routes: readonly WeatherSheetRoute[], now: number): HTMLElement {
  const sel = store.get().activeRouteIndex;
  const head = h('p', { class: 'wx-lead' },
    `${leavingText(st, now)}${st.rests ? ', with the rest breaks' : ''}. Each place at the time the truck gets there. The departure is set in Truck, payment and fuel.`);
  if (!st.routes.length) {
    return h('div', { class: 'wx-compare' }, head, h('p', { class: 'wx-status', role: 'status' }, st.status === 'loading' ? 'Getting the forecast along each route…' : 'No route yet.'));
  }
  const cols = st.routes.map((w, i) => {
    const r = routes[i];
    const isSel = i === sel;
    return h('section', { class: 'wx-col', 'data-selected': String(isSel), 'aria-label': r?.title ?? `Route ${i + 1}` },
      h('h3', { class: 'wx-col-title' }, r?.title ?? `Route ${i + 1}`),
      h('p', { class: 'wx-col-facts' }, r?.facts ?? ''),
      h('span', { class: 'rc-badges' },
        isSel ? h('span', { class: 'rc-badge' }, 'Selected') : null,
        st.best === i ? h('span', { class: 'rc-badge', 'data-kind': 'ok' }, 'Best weather') : null),
      h('p', { class: 'wx-col-head', 'data-hazard': w.summary.worst?.hazard ?? 'clear' }, icon(iconOf(w), 18), h('span', null, w.summary.headline)),
      w.summary.detail ? h('p', { class: 'wx-col-detail' }, w.summary.detail) : null,
      h('ol', { class: 'wx-places' }, ...w.shown.map(placeRow)),
      isSel ? null : h('button', { type: 'button', class: 'rp-btn wx-use', onclick: () => store.set({ activeRouteIndex: i }) }, 'Use this route'));
  });
  return h('div', { class: 'wx-compare' }, head, h('div', { class: 'wx-cols', 'data-n': String(cols.length) }, ...cols));
}
