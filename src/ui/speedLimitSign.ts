// The speed limit sign on the map and on the elevation graph while driving: black on white like a US sign, red with
// white letters when over the limit. While driving it is always there: "?" and a small reason when the limit is not known.
import { isOver, limitAt, signNumber } from '../live/speedLimit';
import type { AppState, Store } from '../state/store';
import { h } from './dom';

export type SignView =
  | { kind: 'limit'; number: number; unit: 'mph' | 'km/h'; over: boolean }
  | { kind: 'unknown'; why: 'no GPS' | 'off route' | 'loading' | 'no data' | 'failed' };

type SignState = Pick<AppState, 'liveMode' | 'progress' | 'speedMps' | 'units' | 'speedLimits' | 'routes' | 'activeRouteIndex'>;

/** What the sign shows for this state; null hides it (not driving). */
export function signView(s: SignState): SignView | null {
  if (s.liveMode === 'off') return null;
  if (!s.progress) return { kind: 'unknown', why: 'no GPS' };
  if (s.progress.offRoute) return { kind: 'unknown', why: 'off route' };
  const lim = s.speedLimits;
  if (!lim || lim.route !== s.routes[s.activeRouteIndex] || lim.status === 'loading') return { kind: 'unknown', why: 'loading' };
  if (lim.status === 'failed') return { kind: 'unknown', why: 'failed' };
  const kmh = limitAt(lim.spans, s.progress.distanceAlong);
  if (kmh === null) return { kind: 'unknown', why: 'no data' };
  return { kind: 'limit', number: signNumber(kmh, s.units), unit: s.units === 'metric' ? 'km/h' : 'mph', over: isOver(s.speedMps, kmh, s.units) };
}

const WHY_TEXT: Record<Extract<SignView, { kind: 'unknown' }>['why'], string> = {
  'no GPS': 'waiting for GPS', 'off route': 'off the route', loading: 'loading', 'no data': 'not on the map', failed: 'could not load',
};

const KEYS = ['liveMode', 'progress', 'speedMps', 'units', 'speedLimits', 'routes', 'activeRouteIndex', 'mapMode', 'elevationExpanded'] as const;

export interface SignOptions {
  /** Checked on every update: true hides this sign (the map's yields to the graph's when both are on screen). */
  yieldTo?: () => boolean;
}

/** A sign that keeps itself up to date; `where` sets its size and place ('map' or 'chart'). */
export function createSpeedLimitSign(store: Store, where: 'map' | 'chart', opts: SignOptions = {}): HTMLElement {
  const num = h('span', { class: 'sl-num' });
  const why = h('span', { class: 'sl-why', 'aria-hidden': 'true' });
  const el = h('div', { class: `sl-sign sl-${where}`, role: 'img', hidden: true },
    h('span', { class: 'sl-top', 'aria-hidden': 'true' }, 'SPEED', h('br'), 'LIMIT'), num, why);
  let last = '';
  const update = (): void => {
    const v = signView(store.get());
    const show = v !== null && !(opts.yieldTo?.() ?? false);
    const key = !show || !v ? '' : v.kind === 'limit' ? `${v.number}|${v.unit}|${v.over}` : `?|${v.why}`;
    if (key === last) return;
    last = key;
    el.hidden = !show;
    if (!show || !v) return;
    if (v.kind === 'limit') {
      num.textContent = String(v.number);
      why.textContent = '';
      el.dataset.over = String(v.over);
      el.dataset.state = 'limit';
      el.setAttribute('aria-label', `Speed limit ${v.number} ${v.unit}${v.over ? ', you are over it' : ''}`);
    } else {
      num.textContent = '?';
      why.textContent = WHY_TEXT[v.why];
      el.dataset.over = 'false';
      el.dataset.state = 'unknown';
      el.setAttribute('aria-label', `Speed limit unknown: ${WHY_TEXT[v.why]}`);
    }
  };
  // layout changes (graph shown or hidden, window resized) are read after the browser has laid the page out
  let queued = false;
  const soon = (): void => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
  store.subscribe([...KEYS], soon);
  window.addEventListener('resize', soon);
  update();
  return el;
}

/** True when the graph's sign has room on screen (its chart is laid out): then the map's sign stands down. */
export function graphSignOnScreen(): boolean {
  const wrap = document.querySelector<HTMLElement>('.pp-chart-wrap');
  if (!wrap) return false;
  const r = wrap.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
}
