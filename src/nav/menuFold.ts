// Wires the folding menu (src/nav/autoHide.ts) to the page: `data-menu` on <html> is the state, the looks and the
// transition are in src/styles/nav.css.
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
    afterScrollMs: NAV.afterScrollMs,
    stopMs: NAV.stopMs,
    keepOpen: () => nav.querySelector(':focus-visible') !== null,
    onChange: (state) => { root.dataset.menu = state; },
  });
  root.dataset.menu = fold.state();
  button.addEventListener('click', () => {
    fold.open();
    nav.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
  });

  const opts = { capture: true, passive: true } as const;
  // where the finger or the mouse went down; a tap on the menu that trembles a little is not a scroll
  let from: { x: number; y: number; onMenu: boolean } | null = null;
  const start = (x: number, y: number, target: EventTarget | null): void => {
    from = { x, y, onMenu: target instanceof Node && (nav.contains(target) || button.contains(target)) };
    fold.press();
  };
  const drag = (x: number, y: number): void => {
    if (from && !from.onMenu && Math.hypot(x - from.x, y - from.y) >= NAV.dragPx) fold.move();
  };
  const end = (): void => {
    from = null;
    fold.release();
  };
  window.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (t) start(t.clientX, t.clientY, e.target); }, opts);
  window.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t) drag(t.clientX, t.clientY); }, opts);
  const lift = (e: TouchEvent): void => { if (e.touches.length === 0) end(); };
  window.addEventListener('touchend', lift, opts);
  window.addEventListener('touchcancel', lift, opts);
  // mouse and pen (fingers are the touch events above: a scroll cancels their pointer events)
  const mouse = (act: (e: PointerEvent) => void) => (e: PointerEvent): void => { if (e.pointerType !== 'touch') act(e); };
  window.addEventListener('pointerdown', mouse((e) => start(e.clientX, e.clientY, e.target)), opts);
  window.addEventListener('pointermove', mouse((e) => drag(e.clientX, e.clientY)), opts);
  window.addEventListener('pointerup', mouse(end), opts);
  window.addEventListener('pointercancel', mouse(end), opts);
  window.addEventListener('wheel', () => fold.move(), opts);
  // momentum after a flick; a scroll the app does by itself (no gesture before it) changes nothing
  window.addEventListener('scroll', () => fold.glide(), opts);
}
