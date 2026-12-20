// The drive bar: what the Map shows while driving, the same in both views (above the route card on a phone, above the
// chart everywhere else). Miles left, the elevation and grade under the truck, the next steep grade, and Stop. When the
// truck leaves the route it says so and that a new route is being found (src/live/autoReroute.ts), with a button to ask
// again by hand. Hidden when not driving: planning shows no empty dashes.
import { LIVE_TICK_MS } from '../config';
import { driveReadings, type DriveReading } from '../live/driveReadings';
import { signedGradeClass } from '../profile/gradeStrip';
import type { Store } from '../state/store';
import { throttle } from '../util/debounce';
import { h } from './dom';
import { signedGradeVar } from './gradeTokens';
import { icon } from './icons';

export interface DriveBarOptions {
  /** Ask for a new route from the current position (the automatic reroute, by hand). */
  rerouteNow(): void;
}

const ARROW = { up: '▲', down: '▼', level: '' } as const;
const DIR_WORD = { up: 'uphill', down: 'downhill', level: 'level' } as const;

export function createDriveBar(store: Store, opts: DriveBarOptions): HTMLElement {
  const cell = (key: string, label: string) => {
    const num = h('span', { class: 'db-num' }, '—');
    const sub = h('span', { class: 'db-sub' });
    const sr = h('span', { class: 'sr-only' });
    const el = h('div', { class: `db-cell db-${key}`, 'data-key': key }, h('span', { class: 'db-label' }, label), num, sub, sr);
    return { el, num, sub, sr };
  };
  const left = cell('left', 'To go');
  const elev = cell('elev', 'Elevation');
  const grade = cell('grade', 'Grade');
  const next = cell('next', 'Next steep grade');
  const stop = h('button', { type: 'button', class: 'db-stop', onclick: () => window.dispatchEvent(new Event('ep:stop-nav')) }, icon('stop', 18), h('span', null, 'Stop'));
  const offText = h('span', { class: 'db-off-text' });
  const offBtn = h('button', { type: 'button', class: 'db-off-btn', onclick: () => opts.rerouteNow() });
  const off = h('div', { class: 'db-off', role: 'alert', hidden: true }, offText, offBtn);
  const wait = h('div', { class: 'db-wait', role: 'status', hidden: true }, 'Waiting for GPS…');
  const cells = h('div', { class: 'db-cells' }, left.el, elev.el, grade.el, next.el);
  const root = h('section', { class: 'drive-bar', 'aria-label': 'Driving', hidden: true }, off, h('div', { class: 'db-row' }, cells, stop), wait);

  const put = (c: ReturnType<typeof cell>, v: DriveReading, colour: boolean) => {
    const arrow = v.dir ? ARROW[v.dir] : '';
    const text = arrow ? `${arrow} ${v.text}` : v.text;
    if (c.num.textContent !== text) c.num.textContent = text;
    const sub = v.sub ?? '';
    if (c.sub.textContent !== sub) c.sub.textContent = sub;
    const sr = v.dir && v.dir !== 'level' ? ` ${DIR_WORD[v.dir]}` : '';
    if (c.sr.textContent !== sr) c.sr.textContent = sr;
    const cls = colour && v.value != null ? signedGradeClass(v.value) : 0;
    const color = cls !== 0 ? signedGradeVar(cls > 0 ? 2 : -2) : '';
    if (c.num.style.color !== color) c.num.style.color = color;
    const level = v.level == null ? '' : String(v.level);
    if (c.el.dataset.level !== level) c.el.dataset.level = level;
  };

  let shown = false;
  const render = () => {
    const s = store.get();
    const on = s.liveMode !== 'off';
    if (on !== shown) {
      shown = on;
      root.hidden = !on;
      window.dispatchEvent(new Event('ep:layout'));
    }
    if (!on) return;
    const r = driveReadings(s, Date.now());
    put(left, r.left, false);
    put(elev, r.elev, false);
    put(grade, r.grade, true);
    put(next, r.next, true);
    off.hidden = !r.offRoute;
    if (r.offRoute) {
      offText.textContent = r.offRoute.finding ? `${r.offRoute.text} · finding a new route…` : r.offRoute.failed ? `${r.offRoute.text} · no new route yet` : r.offRoute.text;
      offBtn.textContent = r.offRoute.finding ? 'Finding…' : 'New route from here';
      offBtn.disabled = r.offRoute.finding;
    }
    wait.hidden = !r.waiting || !!r.offRoute;
    root.classList.toggle('is-waiting', r.waiting);
  };
  const throttled = throttle(render, 250);
  store.subscribe(['liveMode', 'lookahead', 'progress', 'position', 'units', 'profile', 'routes', 'activeRouteIndex', 'rerouteStatus'], throttled);
  // a position grows old without a new one arriving: look again on the clock while driving
  window.setInterval(() => { if (shown) render(); }, LIVE_TICK_MS);
  render();
  return root;
}
