// Wires the folding menu (src/nav/autoHide.ts) to the page: `data-menu` on <html> is the state, the styles are in
// src/styles/nav.css.
import { NAV } from '../config';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { createAutoHide } from './autoHide';

export function mountMenuFold(nav: HTMLElement): void {
  try {
    if (localStorage.getItem(NAV.foldKey) === 'off') return; // browser tests that are not about the folding
  } catch {
    /* storage unavailable: fold as usual */
  }
  const root = document.documentElement;
  const button = h('button', { type: 'button', class: 'nav-burger', 'aria-label': 'Show menu' }, icon('menu', 24));
  document.body.append(button);
  const fold = createAutoHide({
    idleMs: NAV.idleMs,
    settleMs: NAV.settleMs,
    keepOpen: () => nav.querySelector(':focus-visible') !== null,
    onChange: (state) => {
      const roomChanged = (root.dataset.menu === 'open') !== (state === 'open');
      root.dataset.menu = state;
      // the map page grows or shrinks by the menu's room: the sheet and the map's padding follow
      if (roomChanged && state !== 'peek') window.dispatchEvent(new Event('ep:nav-room'));
    },
  });
  root.dataset.menu = fold.state();
  button.addEventListener('click', () => {
    fold.open();
    nav.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
  });

  const opts = { capture: true, passive: true } as const;
  // a touch that starts on ☰ is left to its click: opening under the finger would send the tap to the page below
  const onButton = (e: Event): boolean => e.target instanceof Node && button.contains(e.target);
  const touch = (e: Event): void => { if (!onButton(e)) fold.press(); };
  const lift = (e: TouchEvent): void => { if (!onButton(e) && e.touches.length === 0) fold.release(); };
  window.addEventListener('touchstart', touch, opts);
  window.addEventListener('touchmove', touch, opts);
  window.addEventListener('touchend', lift, opts);
  window.addEventListener('touchcancel', lift, opts);
  // mouse and pen (fingers are the touch events above: a scroll cancels their pointer events)
  const mouse = (act: () => void) => (e: PointerEvent): void => { if (e.pointerType !== 'touch' && !onButton(e)) act(); };
  window.addEventListener('pointerdown', mouse(() => fold.press()), opts);
  window.addEventListener('pointerup', mouse(() => fold.release()), opts);
  window.addEventListener('pointercancel', mouse(() => fold.release()), opts);
  window.addEventListener('pointermove', mouse(() => fold.nudge()), opts);
  window.addEventListener('wheel', () => fold.nudge(), opts);
  window.addEventListener('keydown', () => fold.nudge(), opts);
}
