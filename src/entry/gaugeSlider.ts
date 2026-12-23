// The fuel gauge before filling, as a slider from E to F: optional, so it starts "Not set" and only a touch sets it.
import '../styles/speed.css';
import { h } from '../ui/dom';

export interface GaugeSlider {
  el: HTMLElement;
  /** Percent of the gauge (0 = E, 100 = F), or null while it is not set. */
  value(): number | null;
}

const START = 25;
const MARKS: Readonly<Record<number, string>> = { 0: 'E', 25: '¼', 50: '½', 75: '¾', 100: 'F' };
export const gaugeText = (pct: number): string => (MARKS[pct] ? `${pct}% (${MARKS[pct]})` : `${pct}%`);

export function createGaugeSlider(id: string): GaugeSlider {
  let set = false;
  const input = h('input', { id, class: 'sv-slider en-gauge-input', type: 'range', name: 'gauge', min: 0, max: 100, step: 1, value: START, 'aria-describedby': `${id}-hint` });
  const out = h('output', { class: 'en-gauge-value', for: id });
  const clear = h('button', { type: 'button', class: 'ns-btn en-gauge-clear', onclick: () => { set = false; input.value = String(START); draw(); input.focus(); } }, 'Clear');
  const el = h('div', { class: 'ns-field en-gauge' },
    h('div', { class: 'en-gauge-head' }, h('label', { for: id }, 'Fuel gauge before filling (optional)'), out),
    input,
    h('div', { class: 'en-gauge-marks', 'aria-hidden': 'true' }, ...Object.values(MARKS).map((m) => h('span', null, m))),
    h('div', { class: 'en-gauge-foot' }, h('p', { class: 'en-hint', id: `${id}-hint` }, 'It teaches the app how much your tank holds.'), clear));
  function draw(): void {
    const v = Number(input.value);
    out.textContent = set ? gaugeText(v) : 'Not set';
    input.setAttribute('aria-valuetext', out.textContent);
    input.style.setProperty('--sv-k', String(v / 100));
    el.dataset.set = String(set);
    clear.hidden = !set;
  }
  const touch = (): void => { set = true; draw(); };
  input.addEventListener('input', touch);
  input.addEventListener('click', touch); // a tap right on the thumb changes nothing, yet means "this much"
  draw();
  return { el, value: () => (set ? Number(input.value) : null) };
}
