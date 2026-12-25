// The road signs of the Driving page (Log → Driving): green exits, the white speed sign, yellow diamonds, the blue
// services board. The same signs stand beside the road and in the driver's view. Look: src/styles/driving.css.
import { HABITS } from '../../config';
import type { DayView, HabitsView, Sign } from '../../habits/dayView';
import type { Trend } from '../../habits/usual';
import { h, svg } from '../../ui/dom';

/** "2 h 37", "36 min". */
export const hm = (hours: number): string => { const m = Math.round(hours * 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };
/** "9:21 AM" of hours on the clock. */
export const clock = (hours: number): string => {
  const m = Math.round(hours * 60), hr = Math.floor(m / 60) % 24;
  return `${hr % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hr < 12 ? 'AM' : 'PM'}`;
};

const panel = (tone: string, ...inner: (HTMLElement | null)[]): HTMLElement => h('div', { class: 'dr-panel', 'data-tone': tone }, h('div', null, ...inner));
const line = (a: string, b: string): HTMLElement => h('div', { class: 'dr-line' }, h('span', null, a), h('span', null, b));
const posts = (n: 1 | 2): HTMLElement => h('span', { class: 'dr-posts', 'data-n': String(n) }, h('i'), n === 2 ? h('i') : null);
const on = (n: 1 | 2, ...inner: HTMLElement[]): HTMLElement => h('div', { class: 'dr-sign' }, ...inner, posts(n));

const diamond = (words: string, plate: string): HTMLElement => on(1, h('div', { class: 'dr-diamond' }, h('strong', null, ...words.split(' ').flatMap((w, i) => (i ? [h('br'), w] : [w])))), h('div', { class: 'dr-plate' }, plate));

const TREND: Record<Trend['kind'], [more: string, less: string]> = {
  stretch: ['LONGER DRIVES', 'SHORTER DRIVES'], day: ['LONGER DAYS', 'SHORTER DAYS'], stop: ['LONGER STOPS', 'SHORTER STOPS'],
  start: ['LATER STARTS', 'EARLIER STARTS'], speed: ['FASTER CRUISE', 'SLOWER CRUISE'],
};
const changeText = (t: Trend): string => {
  const by = t.kind === 'speed' ? `${Math.abs(Math.round(t.delta))} mph` : hm(Math.abs(t.delta) / 3600);
  return t.kind === 'start' ? `by ${by} in 2 weeks` : `${t.delta > 0 ? '+' : '−'}${by} in 2 weeks`;
};

export function stopFace(n: number, s: Extract<Sign, { k: 'stop' }>['part'], usual: boolean): HTMLElement {
  const where = s.place ? `${s.place.name}, ${s.place.city}` : usual ? 'your usual stop' : null;
  return h('span', { class: 'dr-exit', 'data-tone': s.held ? 'held' : 'exit' }, h('span', { class: 'dr-exit-no' }, h('span', null, `STOP ${n}`)),
    h('span', { class: 'dr-exit-face' }, h('span', null, h('strong', null, clock(s.a)), where ? h('span', { class: 'dr-where' }, where) : null, h('span', null, `${s.held ? 'held' : 'parked'} ${hm(s.b - s.a)}`))));
}

/** The big sign over the road: what the day comes to. `heading`: it is the page's heading there. */
export function headSign(v: DayView, all: HabitsView, heading: boolean): HTMLElement {
  const u = all.usual;
  const rows = v.usual
    ? [line('Without stopping', hm(v.longestH)), line('Whole day', hm(v.driveH)), v.stopH === null ? null : line('Each stop', hm(v.stopH))]
    : [line('Longest drive', hm(v.longestH)), line(v.open ? 'So far' : 'Whole day', hm(v.driveH)), u ? line('Your usual drive', hm(u.stretchS / 3600)) : null];
  const top = panel('exit', heading ? h('h2', null, v.title) : h('div', { class: 'dr-panel-top' }, v.title), ...rows);
  top.classList.add('dr-head');
  return top;
}

export function trafficLight(): SVGSVGElement {
  const c = (cy: number, tone: string): SVGCircleElement => svg('circle', { cx: 23, cy, r: 13, class: `dr-lamp-${tone}` });
  return svg('svg', { width: 46, height: 112, viewBox: '0 0 46 112', 'aria-hidden': 'true' }, svg('rect', { x: 1, y: 1, width: 44, height: 110, rx: 10, class: 'dr-lamp-box' }), c(22, 'r'), c(56, 'y'), c(90, 'g'));
}

export function signEl(s: Sign, v: DayView, all: HabitsView): HTMLElement {
  switch (s.k) {
    case 'head': return headSign(v, all, false);
    case 'speed': return on(1, h('div', { class: 'dr-speed' }, h('div', null, 'YOUR', h('br'), 'SPEED', h('strong', null, String(Math.round(v.speedMph ?? 0))))),
      h('div', { class: 'dr-note' }, `${HABITS.fastMph} or faster`, h('br'), `${Math.round(v.fastPct ?? 0)}% of the time`));
    case 'stop': return on(2, stopFace(s.n, s.part, v.usual));
    case 'gap': return on(1, h('div', { class: 'dr-note' }, 'Not recorded', h('br'), hm(s.part.b - s.part.a)));
    case 'past': return diamond('PAST YOUR USUAL', `by ${hm(s.over)}`);
    case 'trend': return diamond(TREND[s.trend.kind][s.trend.delta > 0 ? 0 : 1], changeText(s.trend));
    case 'steady': return diamond('STEADY AS EVER', 'no change in 2 weeks');
    case 'places': return on(2, panel('services', h('div', { class: 'dr-board-top' }, 'WHERE YOU STOP MOST'),
      h('ul', { class: 'dr-board' }, ...all.places.map((p) => h('li', null, h('strong', null, p.name), h('span', null, p.city), h('b', null, `${p.visits}×`))))));
    case 'launch': return h('div', { class: 'dr-launch' }, trafficLight(), h('div', null, h('span', null, `0 to ${HABITS.launch.mph} mph`), h('strong', null, `${Math.round(all.launchS ?? 0)} sec`)));
    case 'end': {
      const p = v.endPlace, where = p ? (/^[A-Z]{2}$/.test(p.city) ? `${p.name}, ${p.city}` : p.city) : null; // a place with no name of its own has only its state there
      return h('div', { class: 'dr-park', 'data-open': v.open ? '' : null }, h('strong', { 'aria-hidden': 'true' }, v.open ? '…' : 'P'),
        h('span', null, v.open ? 'So far' : clock(v.t1), h('br'), `${hm(v.driveH)} driven`, where ? h('br') : null, where));
    }
  }
}
