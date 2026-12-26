// Pressing the menu (owner, 2026-12-26: as Apple's Liquid Glass does): the marker swells under the finger and follows it,
// and letting go opens the page under it. A press opens the page that was under the finger when it came down, also when
// the small menu grew meanwhile (src/nav/menuSize.ts). The looks are in src/styles/nav.css and glass.css.
import { NAV } from '../config';

export function mountNavDrop(nav: HTMLElement): void {
  const items = (): HTMLElement[] => [...nav.querySelectorAll<HTMLElement>('.nav-item')].filter((a) => a.offsetWidth > 0);
  /** The item at a point, or the nearest one within `reach` px of it. */
  const itemAt = (x: number, y: number, reach: number): HTMLElement | null => {
    let best: HTMLElement | null = null, bestD = reach;
    for (const a of items()) {
      const r = a.getBoundingClientRect();
      const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (d <= bestD) { best = a; bestD = d - 0.01; }
    }
    return best;
  };
  const aim = (item: HTMLElement | null): void => {
    for (const a of items()) a.toggleAttribute('data-aim', a === item);
  };
  /** The marker's place in items (0 = the first), also between two; null puts it back on the current page. */
  const place = (at: number | null): void => {
    if (at === null) nav.style.removeProperty('--nav-at');
    else nav.style.setProperty('--nav-at', at.toFixed(3));
  };

  let press: { id: number; x: number; y: number; item: HTMLElement | null; slid: boolean } | null = null;
  let done = false; // the click that follows a press handled here

  const end = (): void => {
    press = null;
    delete nav.dataset.press;
    aim(null);
    place(null);
  };
  window.addEventListener('pointerdown', (e) => {
    done = false;
    if (press) { end(); return; } // a second finger: neither counts
    if (!(e.target instanceof Node) || !nav.contains(e.target) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const item = itemAt(e.clientX, e.clientY, NAV.dragPx);
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, item, slid: false };
    if (!item) return;
    nav.dataset.press = 'tap';
    aim(item);
    place(items().indexOf(item));
  }, { capture: true, passive: true });
  window.addEventListener('pointermove', (e) => {
    if (press?.id !== e.pointerId) return;
    if (!press.slid && Math.hypot(e.clientX - press.x, e.clientY - press.y) < NAV.dragPx) return;
    press.slid = true;
    press.item = itemAt(e.clientX, e.clientY, NAV.slideReachPx);
    aim(press.item);
    if (!press.item) { delete nav.dataset.press; place(null); return; } // slid off the menu: letting go does nothing
    nav.dataset.press = 'slide';
    const all = items(), first = all[0]?.getBoundingClientRect(), last = all[all.length - 1]?.getBoundingClientRect();
    if (!first || !last || last.left === first.left) return;
    const at = ((e.clientX - first.left - first.width / 2) / (last.left - first.left)) * (all.length - 1);
    place(Math.min(all.length - 1, Math.max(0, at)));
  }, { capture: true, passive: true });
  window.addEventListener('pointerup', (e) => {
    if (press?.id !== e.pointerId) return;
    const { item } = press;
    done = true;
    item?.click(); // before end(): the marker goes from the finger to the new page, not by way of the old one
    end();
  }, true);
  window.addEventListener('pointercancel', (e) => { if (press?.id === e.pointerId) end(); }, true);
  // the browser's own click after the press; the keyboard, a screen reader and the click() above have no press before them
  nav.addEventListener('click', (e) => {
    if (!done || !e.isTrusted) return;
    done = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
  // a long press is still a press, not the browser's menu for a link
  nav.addEventListener('contextmenu', (e) => { if (press) e.preventDefault(); });
}
