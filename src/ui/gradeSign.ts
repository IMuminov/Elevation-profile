// The grade sign on the map and on the elevation graph while driving: black on white like a US sign, the road's current
// grade in percent (uphill or downhill) where the speed limit used to be, and the current speed in a dark band at its foot.
import type { AppState, Store } from '../state/store';
import { displaySpeed, gradeDirection } from '../util/units';
import { h } from './dom';

type Unit = 'mph' | 'km/h';
/** `speed`: the current speed in `unit`, rounded; null when unknown. `grade`: the number shown, never negative. */
export type GradeView =
  | { kind: 'grade'; grade: string; dir: 'up' | 'down' | 'level'; unit: Unit; speed: number | null }
  | { kind: 'unknown'; why: 'no GPS' | 'off route' | 'no elevation'; unit: Unit; speed: number | null };

type SignState = Pick<AppState, 'liveMode' | 'progress' | 'speedMps' | 'units' | 'lookahead'>;

/** The grade as the sign writes it: one decimal under 10 %, whole percent above. */
export function gradeText(pct: number): string {
  const a = Math.abs(pct);
  return a < 9.95 ? a.toFixed(1) : String(Math.round(a));
}

/** What the sign shows for this state; null hides it (not driving). */
export function gradeView(s: SignState): GradeView | null {
  if (s.liveMode === 'off') return null;
  const unit: Unit = s.units === 'metric' ? 'km/h' : 'mph';
  const speed = displaySpeed(s.speedMps, s.units);
  const unknown = (why: Extract<GradeView, { kind: 'unknown' }>['why']): GradeView => ({ kind: 'unknown', why, unit, speed });
  if (!s.progress) return unknown('no GPS');
  if (s.progress.offRoute) return unknown('off route');
  const g = s.lookahead?.currentGrade;
  if (g === undefined || !Number.isFinite(g)) return unknown('no elevation');
  // "level" and the shown number agree: |grade| under 0.5 % is level (the strip's rule)
  return { kind: 'grade', grade: gradeText(g), dir: gradeDirection(g), unit, speed };
}

const WHY_TEXT: Record<Extract<GradeView, { kind: 'unknown' }>['why'], string> = {
  'no GPS': 'waiting for GPS', 'off route': 'off the route', 'no elevation': 'no elevation',
};
const DIR_TEXT = { up: '▲ UP', down: '▼ DOWN', level: 'LEVEL' } as const;

const KEYS = ['liveMode', 'progress', 'speedMps', 'units', 'lookahead', 'mapMode', 'elevationExpanded'] as const;

export interface SignOptions {
  /** Checked on every update: true hides this sign (the map's yields to the graph's when both are on screen). */
  yieldTo?: () => boolean;
}

/** A sign that keeps itself up to date; `where` sets its size and place ('map' or 'chart'). */
export function createGradeSign(store: Store, where: 'map' | 'chart', opts: SignOptions = {}): HTMLElement {
  const dir = h('span');
  const num = h('span', { class: 'gs-num' });
  const pct = h('span', { class: 'gs-pct' }, '%');
  const why = h('span', { class: 'gs-why', 'aria-hidden': 'true' });
  const cur = h('span', { class: 'gs-cur' });
  const curUnit = h('span', { class: 'gs-cur-unit' });
  const el = h('div', { class: `gs-sign gs-${where}`, role: 'img', hidden: true },
    h('span', { class: 'gs-top', 'aria-hidden': 'true' }, 'GRADE', h('br'), dir),
    h('span', { class: 'gs-row', 'aria-hidden': 'true' }, num, pct), why,
    h('span', { class: 'gs-speed', 'aria-hidden': 'true' }, cur, curUnit));
  let last = '';
  const update = (): void => {
    const v = gradeView(store.get());
    const show = v !== null && !(opts.yieldTo?.() ?? false);
    const key = !show || !v ? '' : v.kind === 'grade' ? `${v.grade}|${v.dir}|${v.unit}|${v.speed}` : `?|${v.why}|${v.unit}|${v.speed}`;
    if (key === last) return;
    last = key;
    el.hidden = !show;
    if (!show || !v) return;
    cur.textContent = v.speed === null ? '–' : String(v.speed);
    curUnit.textContent = v.unit;
    const yours = v.speed === null ? '' : `, your speed ${v.speed} ${v.unit}`;
    el.dataset.state = v.kind;
    if (v.kind === 'grade') {
      dir.textContent = DIR_TEXT[v.dir];
      num.textContent = v.grade;
      pct.hidden = false;
      why.textContent = '';
      el.dataset.dir = v.dir;
      el.setAttribute('aria-label', v.dir === 'level' ? `Road level, grade ${v.grade} percent${yours}` : `${v.dir === 'up' ? 'Uphill' : 'Downhill'} grade ${v.grade} percent${yours}`);
    } else {
      dir.textContent = '';
      num.textContent = '–';
      pct.hidden = true;
      why.textContent = WHY_TEXT[v.why];
      el.dataset.dir = 'level';
      el.setAttribute('aria-label', `Grade unknown: ${WHY_TEXT[v.why]}${yours}`);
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
