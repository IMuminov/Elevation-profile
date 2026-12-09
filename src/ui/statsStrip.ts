import { GPS_STALE_MS, LIVE_TICK_MS } from '../config';
import { predictGrade } from '../live/predictGrade';
import { gradeClass } from '../profile/grades';
import type { AppState, Store } from '../state/store';
import { throttle } from '../util/debounce';
import { formatElevation, formatSignedGrade, gradeDirection, toDisplayDistance } from '../util/units';
import type { AheadPanel } from './aheadPanel';
import { h } from './dom';
import { gradeColor } from './gradeColor';
import type { ProfilePanelHandle } from './profilePanel';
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

/**
 * One persistent driving strip at the bottom of the screen. Order is fixed:
 * Miles left · Elevation · Current grade · Plus 3 seconds · Next steep grade.
 * Secondary trip statistics sit behind a single "Trip details" disclosure.
 */
export function createStatsStrip(store: Store, ahead: AheadPanel, profile: ProfilePanelHandle): HTMLElement {
  const defs: Array<{ key: Key; label: (u: AppState['units']) => string; primary?: boolean }> = [
    { key: 'left', label: (u) => (u === 'imperial' ? 'Miles left' : 'Km left') },
    { key: 'elev', label: () => 'Elevation' },
    { key: 'grade', label: () => 'Current grade', primary: true },
    { key: 'grade3', label: () => 'Plus 3 seconds', primary: true },
    { key: 'steep', label: () => 'Next steep grade' },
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

  const details = h(
    'div',
    { class: 'trip-details', id: 'trip-details', hidden: true, role: 'region', 'aria-label': 'Trip details' },
    ahead.cards,
    profile.parts.tiles,
    profile.parts.steepDetails,
  );
  const more = h(
    'button',
    { type: 'button', class: 'strip-more', 'aria-expanded': 'false', 'aria-controls': 'trip-details' },
    'Trip details',
  );
  const setDetails = (open: boolean) => {
    if (details.hidden === !open) return;
    details.hidden = !open;
    more.setAttribute('aria-expanded', String(open));
    window.dispatchEvent(new Event('ep:layout'));
  };
  more.addEventListener('click', () => setDetails(details.hidden === true));
  // a tap anywhere else (map, chart, planner) closes the popover; Escape too
  document.addEventListener('pointerdown', (e) => {
    if (!details.hidden && e.target instanceof Node && !details.contains(e.target) && !more.contains(e.target)) {
      setDetails(false);
    }
  });
  details.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      setDetails(false);
      more.focus();
    }
  });
  const root = h(
    'section',
    { class: 'stats-strip', 'aria-label': 'Driving statistics', hidden: true },
    ahead.banner,
    details,
    h('div', { class: 'strip-cells' }, ...cells.map((c) => c.el), more),
  );
  root.prepend(mountStripResize(root));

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
      const dark = document.documentElement.dataset.theme === 'dark';
      const color = c.primary && v.value != null ? gradeColor(v.value, dark) : '';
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
