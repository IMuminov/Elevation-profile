// The next-turn sign on the map and on the elevation graph while driving, green like a US guide sign: the turn's arrow,
// how far it is, what to do and onto which road; the current speed in a black band at its foot.
import { nextTurn, turnRoad, turnWords } from '../live/nextTurn';
import type { AppState, Store } from '../state/store';
import type { TurnKind } from '../types';
import { displaySpeed, formatTurnDistance } from '../util/units';
import { h } from './dom';
import { turnIcon } from './turnIcon';

/** `speed`: the current speed in `unit`, rounded; null when unknown. */
export type TurnView =
  | { kind: 'turn'; turn: TurnKind; distance: string; words: string; road: string; unit: Unit; speed: number | null }
  | { kind: 'none'; why: 'no GPS' | 'off route' | 'no turns' | 'arrived'; unit: Unit; speed: number | null };
type Unit = 'mph' | 'km/h';

type SignState = Pick<AppState, 'liveMode' | 'progress' | 'speedMps' | 'units' | 'routes' | 'activeRouteIndex'>;

/** What the sign shows for this state; null hides it (not driving). */
export function turnView(s: SignState): TurnView | null {
  if (s.liveMode === 'off') return null;
  const unit: Unit = s.units === 'metric' ? 'km/h' : 'mph';
  const speed = displaySpeed(s.speedMps, s.units);
  const none = (why: Extract<TurnView, { kind: 'none' }>['why']): TurnView => ({ kind: 'none', why, unit, speed });
  if (!s.progress) return none('no GPS');
  if (s.progress.offRoute) return none('off route');
  const turns = s.routes[s.activeRouteIndex]?.turns;
  if (!turns) return none('no turns');
  const next = nextTurn(turns, s.progress.distanceAlong);
  if (!next) return none('arrived');
  return {
    kind: 'turn', turn: next.turn.kind, distance: formatTurnDistance(next.distanceM, s.units),
    words: turnWords(next.turn), road: turnRoad(next.turn), unit, speed,
  };
}

const WHY_TEXT: Record<Extract<TurnView, { kind: 'none' }>['why'], string> = {
  'no GPS': 'Waiting for GPS', 'off route': 'Off the route', 'no turns': 'No turn info for this route', arrived: 'Arrived',
};

const KEYS = ['liveMode', 'progress', 'speedMps', 'units', 'routes', 'activeRouteIndex', 'mapMode', 'elevationExpanded'] as const;

export interface SignOptions {
  /** Checked on every update: true hides this sign (the map's yields to the graph's when both are on screen). */
  yieldTo?: () => boolean;
}

/** A sign that keeps itself up to date; `where` sets its place ('map' or 'chart'). */
export function createNextTurnSign(store: Store, where: 'map' | 'chart', opts: SignOptions = {}): HTMLElement {
  const iconBox = h('span', { class: 'nt-icon-box' });
  const dist = h('span', { class: 'nt-dist' });
  const words = h('span', { class: 'nt-words' });
  const road = h('span', { class: 'nt-road' });
  const cur = h('span', { class: 'nt-cur' });
  const curUnit = h('span', { class: 'nt-cur-unit' });
  const el = h('div', { class: `nt-sign nt-${where}`, role: 'img', hidden: true },
    h('span', { class: 'nt-head', 'aria-hidden': 'true' }, iconBox, dist), words, road,
    h('span', { class: 'nt-speed', 'aria-hidden': 'true' }, cur, curUnit));
  let last = '';
  let lastIcon: TurnKind | null | undefined;
  const update = (): void => {
    const v = turnView(store.get());
    const show = v !== null && !(opts.yieldTo?.() ?? false);
    const key = !show || !v ? '' : v.kind === 'turn'
      ? `${v.turn}|${v.distance}|${v.words}|${v.road}|${v.unit}|${v.speed}` : `-|${v.why}|${v.unit}|${v.speed}`;
    if (key === last) return;
    last = key;
    el.hidden = !show;
    if (!show || !v) return;
    cur.textContent = v.speed === null ? '–' : String(v.speed);
    curUnit.textContent = v.unit;
    const yours = v.speed === null ? '' : `. Your speed ${v.speed} ${v.unit}`;
    const icon = v.kind === 'turn' ? v.turn : null;
    if (icon !== lastIcon) { iconBox.replaceChildren(turnIcon(icon)); lastIcon = icon; }
    el.dataset.state = v.kind;
    if (v.kind === 'turn') {
      dist.textContent = v.distance;
      words.textContent = v.words;
      road.textContent = v.road;
      el.dataset.turn = v.turn;
      el.setAttribute('aria-label', `In ${v.distance}: ${v.words}${v.road ? `, ${v.road}` : ''}${yours}`);
    } else {
      dist.textContent = '';
      words.textContent = WHY_TEXT[v.why];
      road.textContent = '';
      delete el.dataset.turn;
      el.setAttribute('aria-label', `Next turn: ${WHY_TEXT[v.why]}${yours}`);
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
