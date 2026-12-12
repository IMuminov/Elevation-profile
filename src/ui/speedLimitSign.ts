// The speed limit sign on the map and on the elevation graph while driving: black on white like a US sign, red with
// white letters when over the limit, and the current speed in a dark band at its foot. While driving it is always
// there: "?" and a small reason when the limit is not known. "TRUCK LIMIT" when the road's truck limit is the one shown.
import { isOver, signNumber, spanAt, speedNumber } from '../live/speedLimit';
import type { AppState, Store } from '../state/store';
import { h } from './dom';

/** `speed`: the current speed in the sign's unit, rounded; null when unknown. */
export type SignView =
  | { kind: 'limit'; number: number; truck: boolean; unit: Unit; over: boolean; speed: number | null }
  | { kind: 'unknown'; why: 'no GPS' | 'off route' | 'loading' | 'no data' | 'failed'; unit: Unit; speed: number | null };
type Unit = 'mph' | 'km/h';

type SignState = Pick<AppState, 'liveMode' | 'progress' | 'speedMps' | 'units' | 'speedLimits' | 'routes' | 'activeRouteIndex'>;

/** What the sign shows for this state; null hides it (not driving). */
export function signView(s: SignState): SignView | null {
  if (s.liveMode === 'off') return null;
  const unit: Unit = s.units === 'metric' ? 'km/h' : 'mph';
  const speed = speedNumber(s.speedMps, s.units);
  const unknown = (why: Extract<SignView, { kind: 'unknown' }>['why']): SignView => ({ kind: 'unknown', why, unit, speed });
  if (!s.progress) return unknown('no GPS');
  if (s.progress.offRoute) return unknown('off route');
  const lim = s.speedLimits;
  if (!lim || lim.route !== s.routes[s.activeRouteIndex] || lim.status === 'loading') return unknown('loading');
  if (lim.status === 'failed') return unknown('failed');
  const span = spanAt(lim.spans, s.progress.distanceAlong);
  if (!span) return unknown('no data');
  return { kind: 'limit', number: signNumber(span.kmh, s.units), truck: span.truck ?? false, unit, over: isOver(s.speedMps, span.kmh, s.units), speed };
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
  const topWord = h('span', {}, 'SPEED');
  const num = h('span', { class: 'sl-num' });
  const why = h('span', { class: 'sl-why', 'aria-hidden': 'true' });
  const cur = h('span', { class: 'sl-cur' });
  const curUnit = h('span', { class: 'sl-cur-unit' });
  const el = h('div', { class: `sl-sign sl-${where}`, role: 'img', hidden: true },
    h('span', { class: 'sl-top', 'aria-hidden': 'true' }, topWord, h('br'), 'LIMIT'), num, why,
    h('span', { class: 'sl-speed', 'aria-hidden': 'true' }, cur, curUnit));
  let last = '';
  const update = (): void => {
    const v = signView(store.get());
    const show = v !== null && !(opts.yieldTo?.() ?? false);
    const key = !show || !v ? '' : v.kind === 'limit'
      ? `${v.number}|${v.truck}|${v.unit}|${v.over}|${v.speed}` : `?|${v.why}|${v.unit}|${v.speed}`;
    if (key === last) return;
    last = key;
    el.hidden = !show;
    if (!show || !v) return;
    cur.textContent = v.speed === null ? '–' : String(v.speed);
    curUnit.textContent = v.unit;
    const yours = v.speed === null ? '' : `, your speed ${v.speed} ${v.unit}`;
    if (v.kind === 'limit') {
      topWord.textContent = v.truck ? 'TRUCK' : 'SPEED';
      num.textContent = String(v.number);
      why.textContent = '';
      el.dataset.over = String(v.over);
      el.dataset.state = 'limit';
      el.dataset.truck = String(v.truck);
      el.setAttribute('aria-label', `${v.truck ? 'Truck speed' : 'Speed'} limit ${v.number} ${v.unit}${yours}${v.over ? ', you are over it' : ''}`);
    } else {
      topWord.textContent = 'SPEED';
      num.textContent = '?';
      why.textContent = WHY_TEXT[v.why];
      el.dataset.over = 'false';
      el.dataset.state = 'unknown';
      el.dataset.truck = 'false';
      el.setAttribute('aria-label', `Speed limit unknown: ${WHY_TEXT[v.why]}${yours}`);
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
