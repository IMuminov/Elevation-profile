// Settings → Colour scheme → Liquid Glass: the switch, the slider (as iOS 27 has it: More Clear on the left, More
// Tinted on the right, the usual look in the middle) and a small picture with real controls to judge it by.
import '../styles/speed.css';
import { GLASS } from '../config';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { row } from '../ui/listRow';
import { reveal } from '../ui/motion';
import { glassClear, glassOn, setGlass, setGlassClear } from '../util/glass';

const say = (clear: number): string => (clear === GLASS.clearStart ? 'Default' : clear > GLASS.clearStart ? `${clear}% clear` : `${100 - clear}% tinted`);

function preview(): HTMLElement {
  return h('div', { class: 'lg-preview', 'aria-hidden': 'true' },
    h('span', { class: 'lg-preview-text' }, 'Elevation 4,226 ft'),
    h('span', { class: 'ns-glass lg-preview-round' }, icon('locate', 22)),
    h('span', { class: 'ns-glass lg-preview-pill' }, icon('sun', 20), icon('truck', 20), icon('foldedMap', 20)));
}

export function createGlassGroup(): HTMLElement {
  // the slider runs from clear to tinted, the stored number is the clearness
  const input = h('input', { id: 'lg-tint', class: 'sv-slider', type: 'range', min: 0, max: 100, step: GLASS.clearStep, value: 100 - glassClear() });
  const out = h('output', { for: 'lg-tint', class: 'lg-value' });
  const draw = (): void => {
    const tint = Number(input.value);
    out.textContent = say(100 - tint);
    input.setAttribute('aria-valuetext', out.textContent);
    input.style.setProperty('--sv-k', String(tint / 100));
  };
  input.addEventListener('input', () => { draw(); setGlassClear(100 - Number(input.value)); });
  draw();
  const more = h('div', { class: 'lg-tune', hidden: !glassOn() },
    preview(),
    h('div', { class: 'lg-tune-head' }, h('label', { for: 'lg-tint' }, 'Clearness'), out),
    input,
    h('div', { class: 'lg-ends', 'aria-hidden': 'true' }, h('span', {}, 'More Clear'), h('span', {}, 'More Tinted')));
  const toggle = row({
    title: 'Liquid Glass', subtitle: 'Glass buttons and menus',
    toggle: { checked: glassOn(), onChange: (on) => { setGlass(on); reveal(more, on); } },
  });
  toggle.dataset.setting = 'glass';
  return h('div', { class: 'ns-list lg-group' }, toggle, more);
}
