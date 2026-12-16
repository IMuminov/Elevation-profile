// The grade sign on the map while driving: just the road's current grade as a whole number,
// on a background that runs from red (steep uphill) through grey to cyan (steep downhill). No words, no % sign.
import type { AppState, Store } from '../state/store';
import { GRADE_SIGN } from '../config';
import { displaySpeed, gradeDirection } from '../util/units';
import { h } from './dom';
import { inkOn } from './gradeTokens';

type Unit = 'mph' | 'km/h';
/** `speed`: the current speed in `unit`, rounded; null when unknown. `grade`: the number shown, never negative. */
export type GradeView =
  | { kind: 'grade'; grade: string; pct: number; dir: 'up' | 'down' | 'level'; unit: Unit; speed: number | null }
  | { kind: 'unknown'; why: 'no GPS' | 'off route' | 'no elevation'; unit: Unit; speed: number | null };

type SignState = Pick<AppState, 'liveMode' | 'progress' | 'speedMps' | 'units' | 'lookahead'>;

/** The grade as the sign writes it: a whole number, never signed. */
export function gradeText(pct: number): string {
  return String(Math.round(Math.abs(pct)));
}

const hex = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

/** Background for a signed grade: `up` at +fullPct or steeper, `down` at -fullPct or steeper, a linear mix between. */
export function gradeColor(pct: number): string {
  const t = (Math.max(-GRADE_SIGN.fullPct, Math.min(GRADE_SIGN.fullPct, pct)) / GRADE_SIGN.fullPct + 1) / 2; // 0 = down, 1 = up
  const a = hex(GRADE_SIGN.down), b = hex(GRADE_SIGN.up);
  return '#' + a.map((v, i) => Math.round(v + (b[i]! - v) * t).toString(16).padStart(2, '0')).join('');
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
  return { kind: 'grade', grade: gradeText(g), pct: g, dir: gradeDirection(g), unit, speed };
}

const WHY_TEXT: Record<Extract<GradeView, { kind: 'unknown' }>['why'], string> = {
  'no GPS': 'waiting for GPS', 'off route': 'off the route', 'no elevation': 'no elevation',
};
const KEYS = ['liveMode', 'progress', 'speedMps', 'units', 'lookahead', 'mapMode'] as const;

/** A sign on the map that keeps itself up to date. */
export function createGradeSign(store: Store): HTMLElement {
  const num = h('span', { class: 'gs-num' });
  const el = h('div', { class: 'gs-sign gs-map', role: 'img', hidden: true }, num);
  let last = '';
  const update = (): void => {
    const v = gradeView(store.get());
    const show = v !== null;
    const key = !show || !v ? '' : v.kind === 'grade' ? `${v.grade}|${v.dir}|${Math.round(v.pct * 10)}|${v.unit}|${v.speed}` : `?|${v.why}|${v.unit}|${v.speed}`;
    if (key === last) return;
    last = key;
    el.hidden = !show;
    if (!show || !v) return;
    const yours = v.speed === null ? '' : `, your speed ${v.speed} ${v.unit}`;
    el.dataset.state = v.kind;
    const bg = v.kind === 'grade' ? gradeColor(v.pct) : GRADE_SIGN.unknown;
    el.style.backgroundColor = bg;
    el.style.color = inkOn(bg);
    if (v.kind === 'grade') {
      num.textContent = v.grade;
      el.dataset.dir = v.dir;
      el.setAttribute('aria-label', v.dir === 'level' ? `Road level, grade ${v.grade} percent${yours}` : `${v.dir === 'up' ? 'Uphill' : 'Downhill'} grade ${v.grade} percent${yours}`);
    } else {
      num.textContent = '–';
      el.dataset.dir = 'level';
      el.setAttribute('aria-label', `Grade unknown: ${WHY_TEXT[v.why]}${yours}`);
    }
  };
  // store changes that come in a burst are drawn once, on the next frame
  let queued = false;
  const soon = (): void => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; update(); }); } };
  store.subscribe([...KEYS], soon);
  update();
  return el;
}
