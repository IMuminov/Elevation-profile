// From the driver's seat (Log → Driving, owner's choice R): the day driven again. Drive plays it, Next sign goes to the
// next road sign, the strip moves to any hour. Everything on it is drawn for one moment `t` (hours on the clock).
import { HABITS } from '../../config';
import { cabSigns, drivenAt, partAt, whenDriven, type DayView, type HabitsView, type PlacedSign } from '../../habits/dayView';
import { h, svg } from '../../ui/dom';
import { dashAt, gaugeMax, ground, signPose, skyAt } from './cabMath';
import { createDial } from './dials';
import { random } from './roadArt';
import { clock, hm, signEl } from './signs';

export interface CabOpts { width: number; height: number; /** Kept clear for the shields and the bar (px). */ top: number; bottom: number; /** Back to the road; none when it stands beside this. */ back: (() => void) | null }
export interface CabView { el: HTMLElement; /** Go to an hour of the clock; none: the first sign. */ goTo(t: number | null): void; time(): number; stop(): void }

/** The design's size between the bars, and the height of the dashboard in it. */
const DESIGN_W = 402, DESIGN_H = 668, DASH = 228;
const OVERHEAD = new Set(['head', 'places', 'end']);
const BEFORE = 0.1; // a sign is read this many hours before the truck is at it

/** A row of hills from x0 to x1, `high` at most over `base`. */
function hills(base: number, high: number, x0: number, x1: number, seed: number): string {
  const rnd = random(seed), n = Math.ceil((x1 - x0) / 22);
  let y = 0.5, d = `M${x0} ${base + 6}`;
  for (let i = 0; i <= n; i++) { y = Math.min(1, Math.max(0.15, y + (rnd() - 0.5) * 0.5)); d += `L${(x0 + i * 22).toFixed(0)} ${(base - y * high).toFixed(1)}`; }
  return `${d}L${x1 + 22} ${base + 6}Z`;
}

export function createCabView(v: DayView, all: HabitsView, o: CabOpts): CabView {
  const k = Math.min(1.6, Math.max(0.85, Math.min(o.width / DESIGN_W, (o.height - o.top - o.bottom) / DESIGN_H)));
  const heightPx = Math.max(o.height, o.top + o.bottom + DESIGN_H * k * 0.98);
  const W = o.width / k, Hv = heightPx / k, top = o.top / k, dashY = Hv - o.bottom / k - DASH;
  const horizon = top + (dashY - top) * 0.525, depth = dashY + 30 - horizon, cx = W / 2 - 201, x0 = -cx - 40, x1 = W - cx + 40;
  const signs: (PlacedSign & { el: HTMLElement })[] = cabSigns(v, all).map((s) => ({ ...s, el: h('div', { class: 'dr-hang', 'data-over': OVERHEAD.has(s.sign.k) ? '' : null }, h('div', null, signEl(s.sign, v, all))) }));
  const when = (s: PlacedSign): number => whenDriven(v, Math.max(0, s.at - BEFORE));
  let t = signs[0] ? when(signs[0]) : v.t0, raf = 0;

  // ---- the drawing ----
  const far = svg('path', { d: hills(horizon, 104, x0, x1 + 260, 2), class: 'dr-far' }), near = svg('path', { d: hills(horizon, 50, x0, x1 + 520, 9), class: 'dr-near' });
  const fields = svg('path', { class: 'dr-fields' }), dashes = svg('path', { class: 'dr-white' });
  const edge = (x: number, w: number): string => `M${201 + Math.sign(x)} ${horizon}L${201 + x} ${horizon + depth}h${w}Z`;
  const reach = depth * 1.55;
  const sun = h('div', { class: 'dr-sun' }), sky = h('div', { class: 'dr-sky' }, sun);
  const scene = svg('svg', { class: 'dr-scene', width: W, height: Hv, viewBox: `${-cx} 0 ${W} ${Hv}`, 'aria-hidden': 'true' }, far, near,
    svg('rect', { x: x0, y: horizon, width: x1 - x0, height: depth + 40, class: 'dr-land' }), fields,
    svg('path', { d: `M201 ${horizon}L${201 - reach} ${horizon + depth}H${201 + reach}Z`, class: 'dr-tar' }),
    svg('path', { d: edge(-reach * 0.92, 20) + edge(reach * 0.92, -20), class: 'dr-white' }), dashes,
    svg('path', { d: `M${x0} ${dashY + 26}Q201 ${dashY - 34} ${x1} ${dashY + 26}V${Hv + 10}H${x0}Z`, class: 'dr-dashboard' }));

  // ---- the dashboard ----
  const max = gaugeMax(v.longestH);
  const since = createDial(max, max / 4, all.usual ? all.usual.stretchS / 3600 : null), speed = createDial(80, 20, all.usual?.speedMph ?? null);
  const sinceName = h('span', { class: 'dr-dial-name' });
  const time = h('strong', { class: 'dr-clock' }), sofar = h('span', { class: 'dr-sofar' }), state = h('span', { class: 'dr-state' });
  const play = h('button', { type: 'button', class: 'dr-play', onclick: () => { if (raf) stop(); else run(); } });
  const range = h('input', { type: 'range', min: '0', max: '1000', step: '1', 'aria-label': 'Move through the day', oninput: () => { stop(); show(v.t0 + (Number(range.value) / 1000) * (v.t1 - v.t0)); } });
  const strip = h('div', { class: 'dr-strip' }, ...v.parts.map((p) => h('i', { 'data-kind': p.held ? 'held' : p.kind, style: { left: `${((p.a - v.t0) / (v.t1 - v.t0)) * 100}%`, width: `calc(${((p.b - p.a) / (v.t1 - v.t0)) * 100}% - 2px)` } })), range);
  const dash = h('div', { class: 'dr-dash', style: { top: `${dashY}px` } },
    h('div', { class: 'dr-gauges' }, h('div', null, since.el, sinceName), h('div', { class: 'dr-mid' }, time, sofar, state), h('div', null, speed.el, h('span', { class: 'dr-dial-name' }, 'Speed'))),
    h('div', { class: 'dr-controls' }, play, strip, h('button', { type: 'button', class: 'dr-next', onclick: () => next() }, 'Next sign')));
  const back = o.back ? h('button', { type: 'button', class: 'dr-back', style: { top: `${dashY - 62}px` }, onclick: o.back }, '‹ The road') : null;
  const stage = h('div', { class: 'dr-stage', style: { width: `${W}px`, height: `${Hv}px`, transform: `scale(${k})` } }, sky, scene,
    h('div', { class: 'dr-hangs', style: { left: `${cx}px` }, 'aria-hidden': 'true' }, ...signs.map((s) => s.el)), dash, back);
  const el = h('section', { class: 'dr-cab', style: { width: `${o.width}px` }, 'aria-label': `${v.title} from the driver’s seat` }, h('div', { class: 'dr-cab-size', style: { height: `${heightPx}px` } }, stage));

  const WORD = { driving: 'Driving', stopped: 'Stopped', held: 'Held', gap: 'Not recorded', done: v.open ? 'So far' : 'Parked' } as const;
  function show(at: number): void {
    t = Math.min(v.t1, Math.max(v.t0, at));
    const d = dashAt(v, t), c = skyAt(t);
    sky.style.background = `linear-gradient(${c.top} 0, ${c.bottom} ${horizon}px)`;
    sun.hidden = c.sun === null;
    if (c.sun !== null) sun.style.transform = `translate(${(W * (0.08 + c.sun * 0.84)).toFixed(1)}px, ${(horizon - Math.sin(0.12 + c.sun * 2.9) * (horizon - top) * 0.72).toFixed(1)}px)`;
    far.setAttribute('transform', `translate(${(-d.driven * 8).toFixed(1)} 0)`);
    near.setAttribute('transform', `translate(${(-d.driven * 19).toFixed(1)} 0)`);
    const g = ground(d.driven, horizon, depth, x0, x1);
    fields.setAttribute('d', g.fields); dashes.setAttribute('d', g.dashes);
    signs.forEach((s, i) => {
      const over = OVERHEAD.has(s.sign.k), p = signPose(s.at - d.driven, !over, horizon);
      s.el.hidden = !p;
      if (!p) return;
      s.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) scale(${p.scale.toFixed(4)})`;
      s.el.style.opacity = p.opacity.toFixed(2);
      s.el.style.zIndex = String(signs.length - i);
    });
    const u = all.usual, moving = d.state === 'driving' || d.state === 'done';
    since.set(d.since, moving ? hm(d.since) : '0 min');
    speed.set(d.mph, `${Math.round(d.mph)} mph`);
    sinceName.textContent = u && !v.usual && d.since > u.stretchS / 3600 ? 'Past your usual' : 'Since last stop';
    time.textContent = clock(t);
const [much, what] = moving ? [hm(d.driven), 'driven so far'] : [hm(d.standing), d.state === 'held' ? 'waiting' : d.state === 'gap' ? 'not recorded' : 'parked'];
    sofar.replaceChildren(much, h('br'), what);
    state.textContent = WORD[d.state]; state.dataset.state = d.state;
    range.value = String(Math.round(((t - v.t0) / (v.t1 - v.t0)) * 1000));
    range.setAttribute('aria-valuetext', `${clock(t)}, ${WORD[d.state]}, ${much} ${what}`);
    play.textContent = raf ? 'Pause' : 'Drive';
  }

  // ---- moving ----
  function stop(): void { if (!raf) return; cancelAnimationFrame(raf); raf = 0; play.textContent = 'Drive'; }
  /** Calls `step` with the seconds since the last frame until it says it is done. */
  function animate(step: (s: number) => boolean): void {
    stop();
    let last = performance.now();
    const frame = (n: number): void => {
      const s = Math.min(0.05, Math.max(0, (n - last) / 1000));
      last = n;
      if (!el.isConnected || !step(s)) { raf = 0; play.textContent = 'Drive'; return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    play.textContent = 'Pause';
  }
  function run(): void {
    if (t >= v.t1 - 0.001) t = v.t0;
    animate((s) => {
      const parked = partAt(v, t)?.kind !== 'drive', driven = drivenAt(v, t);
      // slower past a sign, so there is time to read it
      const ahead = signs.map((x) => x.at - driven).find((z) => z > 0.05) ?? 1;
      show(t + s * (parked ? HABITS.playParkedHps : ahead < 0.2 ? 0.05 + ahead * 0.35 : HABITS.playHps));
      return t < v.t1;
    });
  }
  function next(): void {
    const s = signs.find((x) => when(x) > t + 0.02) ?? signs[0];
    if (!s) return;
    const from = t, to = when(s);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { stop(); show(to); return; }
    let done = 0;
    animate((sec) => { done = Math.min(1, done + (sec * 1000) / HABITS.glideMs); show(from + (to - from) * done * done * (3 - 2 * done)); return done < 1; });
  }
  show(t);
  return { el, goTo(at) { stop(); show(at === null ? (signs[0] ? when(signs[0]) : v.t0) : at - 0.01); }, time: () => t, stop };
}
