// Wires the shrinking menu (src/nav/autoHide.ts) to the page: `data-menu` on <html> is the state, the looks and the
// transition are in src/styles/nav.css.
import { NAV } from '../config';
import { createAutoHide } from './autoHide';

export function mountMenuSize(nav: HTMLElement): void {
  try {
    if (localStorage.getItem(NAV.foldKey) === 'off') return; // browser tests that are not about the size
  } catch {
    /* storage unavailable: shrink as usual */
  }
  const root = document.documentElement;
  let mouseNear = false;
  const menu = createAutoHide({
    idleMs: NAV.idleMs,
    afterScrollMs: NAV.afterScrollMs,
    stopMs: NAV.stopMs,
    keepOpen: () => mouseNear || nav.querySelector(':focus-visible') !== null,
    onChange: (state) => { root.dataset.menu = state; },
  });
  root.dataset.menu = menu.state();

  // The menu grows while the finger is on it, so what is under the finger changes: the tap goes to the page that was
  // under it when it came down. Beside the items (the margin around the small menu) it only grows.
  let aimed: HTMLElement | null = null;
  const itemAt = (x: number, y: number): HTMLElement | null => {
    const box = nav.getBoundingClientRect();
    if (x < box.left || x > box.right || y < box.top - NAV.dragPx || y > box.bottom + NAV.dragPx) return null;
    let best: HTMLElement | null = null, bestD = Infinity;
    for (const a of nav.querySelectorAll<HTMLElement>('a')) {
      const r = a.getBoundingClientRect();
      if (r.width === 0) continue; // Settings, except on the rail
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d < bestD) { best = a; bestD = d; }
    }
    return bestD <= NAV.dragPx ? best : null;
  };
  let regrown = false;
  nav.addEventListener('click', (e) => {
    if (!regrown || e.detail === 0) return; // detail 0: the keyboard, or the click made here
    regrown = false;
    e.preventDefault();
    e.stopPropagation();
    aimed?.click();
  }, true);

  const opts = { capture: true, passive: true } as const;
  // where the finger or the mouse went down; a tap on the menu that trembles a little is not a scroll
  let from: { x: number; y: number; onMenu: boolean } | null = null;
  const start = (x: number, y: number, target: EventTarget | null): void => {
    const onMenu = target instanceof Node && nav.contains(target);
    from = { x, y, onMenu };
    menu.press();
    regrown = onMenu && menu.state() === 'small';
    if (regrown) {
      aimed = itemAt(x, y);
      menu.grow();
    }
  };
  const drag = (x: number, y: number): void => {
    if (from && !from.onMenu && Math.hypot(x - from.x, y - from.y) >= NAV.dragPx) menu.move();
  };
  const end = (): void => {
    from = null;
    menu.release();
  };
  window.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (t && e.touches.length === 1) start(t.clientX, t.clientY, e.target); }, opts);
  window.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t) drag(t.clientX, t.clientY); }, opts);
  const lift = (e: TouchEvent): void => { if (e.touches.length === 0) end(); };
  window.addEventListener('touchend', lift, opts);
  window.addEventListener('touchcancel', lift, opts);
  // mouse and pen (fingers are the touch events above: a scroll cancels their pointer events)
  const mouse = (act: (e: PointerEvent) => void) => (e: PointerEvent): void => { if (e.pointerType !== 'touch') act(e); };
  window.addEventListener('pointerdown', mouse((e) => start(e.clientX, e.clientY, e.target)), opts);
  window.addEventListener('pointermove', mouse((e) => {
    drag(e.clientX, e.clientY);
    const r = nav.getBoundingClientRect(), m = NAV.mouseNearPx;
    mouseNear = e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m;
    if (mouseNear && !from && menu.state() === 'small') menu.grow(); // the mouse is on its way to it
  }), opts);
  window.addEventListener('pointerup', mouse(end), opts);
  window.addEventListener('pointercancel', mouse(end), opts);
  document.documentElement.addEventListener('pointerleave', () => { mouseNear = false; });
  nav.addEventListener('focusin', () => { if (nav.querySelector(':focus-visible')) menu.grow(); });
  window.addEventListener('wheel', () => { if (!mouseNear) menu.move(); }, opts);
  // momentum after a flick; a scroll the app does by itself (no gesture before it) changes nothing
  window.addEventListener('scroll', () => menu.glide(), opts);
}
