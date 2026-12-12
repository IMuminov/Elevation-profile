import { GPS_STALE_MS, LIVE_TICK_MS, STRIP_HIDDEN_KEY } from '../config';
import { predictGrade } from '../live/predictGrade';
import { gradeClass } from '../profile/grades';
import type { AppState, Store } from '../state/store';
import { throttle } from '../util/debounce';
import { formatElevation, formatSignedGrade, gradeDirection, toDisplayDistance } from '../util/units';
import type { AheadPanel } from './aheadPanel';
import { h } from './dom';
import { signedGradeClass } from '../profile/gradeStrip';
import { signedGradeVar } from './gradeTokens';
import { icon } from './icons';
import { mountStripResize } from './stripResize';

type Key = 'left' | 'elev' | 'grade' | 'grade3' | 'steep';
export interface StripReading {
  text: string;
  /** Grade direction indicator for grade readings. */
  dir?: 'up' | 'down' | 'level';
  /** 0..4 grade class (colour band) for grade readings. */
  level?: number;
  /** Signed grade in %, for colouring. */
  value?: number;
}
export type StripReadings = Record<Key, StripReading>;

const DASH: StripReading = { text: '—' };
const DIR_WORD = { up: 'uphill', down: 'downhill', level: 'level' } as const;

/** Pure: the five driving readings for a state at time `now`. */
export function stripReadings(s: AppState, now: number): StripReadings {
  const u = s.units;
  const live = s.liveMode !== 'off';
  const fresh = !!s.position && now - s.position.timestamp <= GPS_STALE_MS;
  const p = s.progress;
  const la = s.lookahead;
  const valid = live && fresh && !!p && !p.offRoute && !!la && !!s.profile;
  const grade = (g: number): StripReading => ({ text: formatSignedGrade(g), dir: gradeDirection(g), level: gradeClass(g), value: g });
  const total = s.routes[s.activeRouteIndex]?.distance ?? s.profile?.stats.totalDistance ?? null;
  const left = live && p && s.profile ? s.profile.stats.totalDistance - p.distanceAlong : total;
  const pred = live
    ? predictGrade({
        profile: s.profile,
        progress: p,
        speedMps: s.speedMps,
        fixTimestamp: s.position?.timestamp ?? null,
        now,
      })
    : null;
  return {
    left: left == null ? DASH : { text: Math.round(toDisplayDistance(Math.max(0, left), u)).toString() },
    elev: valid ? { text: formatElevation(la.currentElevation, u) } : DASH,
    grade: valid ? grade(la.currentGrade) : DASH,
    grade3: pred?.grade != null ? grade(pred.grade) : DASH,
    steep: valid ? (la.nextSteep ? grade(la.nextSteep.avgGrade) : { text: 'None' }) : DASH,
  };
}

const readHidden = (): boolean => {
  try { return localStorage.getItem(STRIP_HIDDEN_KEY) === '1'; } catch { return false; }
};

/**
 * One persistent driving strip at the bottom of the screen (tablet and up; phones do without it). Order is fixed:
 * Miles left · Elevation · Grade · Grade +3 s · Next steep. Five equal cells, numbers all one size. A small button at
 * its side hides it (the elevation chart takes the room) and brings it back; the choice is remembered.
 */
export function createStatsStrip(store: Store, ahead: AheadPanel): HTMLElement {
  const defs: Array<{ key: Key; label: (u: AppState['units']) => string; primary?: boolean }> = [
    { key: 'left', label: (u) => (u === 'imperial' ? 'Miles left' : 'Km left') },
    { key: 'elev', label: () => 'Elevation' },
    { key: 'grade', label: () => 'Grade', primary: true },
    { key: 'grade3', label: () => 'Grade +3 s', primary: true },
    { key: 'steep', label: () => 'Next steep' },
  ];
  const cells = defs.map((d) => {
    const labelEl = h('span', { class: 'stat-label' }, d.label(store.get().units));
    const dir = h('span', { class: 'stat-dir', 'aria-hidden': 'true' });
    const num = h('span', { class: 'stat-num' }, '—');
    const sr = h('span', { class: 'sr-only' });
    const el = h(
      'div',
      { class: `stat stat-${d.key}${d.primary ? ' stat-primary' : ''}`, 'data-key': d.key },
      labelEl,
      h('span', { class: 'stat-value' }, dir, num, sr),
    );
    return { ...d, el, labelEl, dir, num, sr };
  });

  const toggle = h('button', { type: 'button', class: 'strip-toggle', 'aria-controls': 'strip-cells' });
  const cellsEl = h('div', { class: 'strip-cells', id: 'strip-cells' }, ...cells.map((c) => c.el));
  const root = h(
    'section',
    { class: 'stats-strip', 'aria-label': 'Driving statistics', hidden: true },
    ahead.banner,
    cellsEl,
    toggle,
  );
  root.prepend(mountStripResize(root));
  const setHidden = (hide: boolean, save: boolean) => {
    root.classList.toggle('is-collapsed', hide);
    cellsEl.hidden = hide;
    const label = hide ? 'Show driving statistics' : 'Hide driving statistics';
    toggle.setAttribute('aria-label', label);
    toggle.setAttribute('aria-expanded', String(!hide));
    toggle.title = label;
    toggle.replaceChildren(icon(hide ? 'chevronUp' : 'chevronDown', 18));
    if (save) {
      try { localStorage.setItem(STRIP_HIDDEN_KEY, hide ? '1' : '0'); } catch { /* not remembered */ }
    }
    window.dispatchEvent(new Event('ep:layout'));
  };
  toggle.addEventListener('click', () => setHidden(!root.classList.contains('is-collapsed'), true));
  setHidden(readHidden(), false);

  const render = () => {
    const s = store.get();
    root.hidden = !(s.routes.length > 0 || s.profile || s.liveMode !== 'off');
    const r = stripReadings(s, Date.now());
    for (const c of cells) {
      const v = r[c.key];
      const text = c.label(s.units);
      if (c.labelEl.textContent !== text) c.labelEl.textContent = text;
      if (c.num.textContent !== v.text) c.num.textContent = v.text;
      const dir = v.dir ?? '';
      if (c.el.dataset.dir !== dir) {
        c.el.dataset.dir = dir;
        c.dir.textContent = dir === 'up' ? '▲' : dir === 'down' ? '▼' : dir === 'level' ? '▬' : '';
        c.sr.textContent = dir ? ` ${DIR_WORD[dir]}` : '';
      }
      // the strong climb / descent token (text-safe on the page); flat stays in the text colour
      const cls = v.value != null ? signedGradeClass(v.value) : 0;
      const color = c.primary && cls !== 0 ? signedGradeVar(cls > 0 ? 2 : -2) : '';
      if (c.num.style.color !== color) c.num.style.color = color;
      const level = v.level == null ? '' : String(v.level);
      if (c.el.dataset.level !== level) c.el.dataset.level = level;
    }
  };
  const throttled = throttle(render, 250);
  store.subscribe(
    ['liveMode', 'lookahead', 'progress', 'position', 'speedMps', 'units', 'profile', 'routes', 'activeRouteIndex'],
    throttled,
  );
  // staleness is time-based: re-evaluate even without new fixes
  window.setInterval(render, LIVE_TICK_MS);
  render();
  return root;
}
