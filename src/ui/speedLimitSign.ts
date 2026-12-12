// The speed limit sign on the map and on the elevation graph while driving: black on white like a US sign, red with
// white letters when over the limit. Hidden off the route, off live, and where the road has no posted limit.
import { isOver, limitAt, signNumber } from '../live/speedLimit';
import type { AppState, Store } from '../state/store';
import { h } from './dom';

export interface SignView { number: number; unit: 'mph' | 'km/h'; over: boolean }

/** What the sign shows for this state; null hides it. */
export function signView(s: Pick<AppState, 'liveMode' | 'progress' | 'speedMps' | 'units' | 'speedLimits' | 'routes' | 'activeRouteIndex'>): SignView | null {
  if (s.liveMode === 'off' || !s.progress || s.progress.offRoute) return null;
  const lim = s.speedLimits;
  if (!lim || lim.route !== s.routes[s.activeRouteIndex]) return null;
  const kmh = limitAt(lim.spans, s.progress.distanceAlong);
  if (kmh === null) return null;
  return { number: signNumber(kmh, s.units), unit: s.units === 'metric' ? 'km/h' : 'mph', over: isOver(s.speedMps, kmh, s.units) };
}

const KEYS = ['liveMode', 'progress', 'speedMps', 'units', 'speedLimits', 'routes', 'activeRouteIndex'] as const;

/** A sign that keeps itself up to date; `where` sets its size and place ('map' or 'chart'). */
export function createSpeedLimitSign(store: Store, where: 'map' | 'chart'): HTMLElement {
  const num = h('span', { class: 'sl-num' });
  const el = h('div', { class: `sl-sign sl-${where}`, role: 'img', hidden: true },
    h('span', { class: 'sl-top', 'aria-hidden': 'true' }, 'SPEED', h('br'), 'LIMIT'), num);
  let last = '';
  const update = (s: AppState): void => {
    const v = signView(s);
    const key = v ? `${v.number}|${v.unit}|${v.over}` : '';
    if (key === last) return;
    last = key;
    el.hidden = v === null;
    if (!v) return;
    num.textContent = String(v.number);
    el.dataset.over = String(v.over);
    el.setAttribute('aria-label', `Speed limit ${v.number} ${v.unit}${v.over ? ', you are over it' : ''}`);
  };
  store.subscribe([...KEYS], update);
  update(store.get());
  return el;
}
