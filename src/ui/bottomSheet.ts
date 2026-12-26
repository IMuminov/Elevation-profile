import { h } from './dom';

export type SheetSnap = 'collapsed' | 'half' | 'full';

export interface BottomSheet {
  setSnap(s: SheetSnap): void;
  getSnap(): SheetSnap;
  /** Re-compute heights (call on resize / top-bar changes). */
  layout(): void;
  /** Currently visible height in px. */
  visibleHeight(): number;
  enable(on: boolean): void;
  handle: HTMLElement;
}

const COLLAPSED_PX = 72;
const ORDER: SheetSnap[] = ['collapsed', 'half', 'full'];

/**
 * Turns `root` into a draggable bottom sheet. `body` is the scrollable content; `topInset()` returns the space
 * the sheet must leave free at the top (the top bar).
 */
export function createBottomSheet(
  root: HTMLElement,
  body: HTMLElement,
  topInset: () => number,
  onChange: () => void,
  /** Space reserved under the sheet (the stats strip). */
  bottomInset: () => number = () => 0,
): BottomSheet {
  const handle = h('button', {
    type: 'button',
    class: 'sheet-handle',
    'aria-expanded': 'false',
    'aria-label': 'Expand or collapse the elevation panel',
  });
  handle.append(h('span', { class: 'sheet-grip' }));
  root.prepend(handle);

  let enabled = false;
  let snap: SheetSnap = 'collapsed';
  let visible = COLLAPSED_PX;
  let fullH = 0;
  let dragging = false;

  /** The sheet's natural height: a short panel never opens taller than its content. */
  const contentH = (): number => {
    const headerH = (root.querySelector('.pp-header') as HTMLElement | null)?.offsetHeight ?? 0;
    return handle.offsetHeight + headerH + body.scrollHeight + 12;
  };
  const heights = (): Record<SheetSnap, number> => ({
    collapsed: COLLAPSED_PX,
    half: Math.max(COLLAPSED_PX, Math.min(Math.round((window.innerHeight - bottomInset()) * 0.45), contentH())),
    full: fullH,
  });

  const apply = (animate: boolean) => {
    root.style.transition = animate ? 'transform var(--m-slide) var(--m-spring)' : 'none';
    root.style.height = `${fullH}px`;
    root.style.transform = `translateY(${Math.max(0, fullH - visible)}px)`;
    const headerH = (root.querySelector('.pp-header') as HTMLElement | null)?.offsetHeight ?? 0;
    body.style.maxHeight = `${Math.max(0, visible - headerH - handle.offsetHeight - 4)}px`;
    handle.setAttribute('aria-expanded', String(snap !== 'collapsed'));
    onChange();
  };

  const layout = () => {
    if (!enabled) return;
    fullH = Math.max(COLLAPSED_PX + 120, Math.round(window.innerHeight * 0.9 - topInset() - bottomInset()));
    visible = Math.min(heights()[snap], fullH);
    apply(false);
  };

  const setSnap = (s: SheetSnap) => {
    snap = s;
    if (!enabled) return;
    fullH = Math.max(COLLAPSED_PX + 120, Math.round(window.innerHeight * 0.9 - topInset() - bottomInset()));
    visible = Math.min(heights()[s], fullH);
    apply(true);
  };

  let startY = 0;
  let startVisible = 0;
  let lastY = 0;
  let lastT = 0;
  let velocity = 0; // px/ms, positive = moving down
  let moved = 0;

  handle.addEventListener('pointerdown', (e) => {
    if (!enabled) return;
    dragging = true;
    moved = 0;
    startY = lastY = e.clientY;
    lastT = e.timeStamp;
    startVisible = visible;
    velocity = 0;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dt = Math.max(1, e.timeStamp - lastT);
    velocity = (e.clientY - lastY) / dt;
    lastY = e.clientY;
    lastT = e.timeStamp;
    moved = Math.max(moved, Math.abs(e.clientY - startY));
    visible = Math.min(fullH, Math.max(COLLAPSED_PX, startVisible - (e.clientY - startY)));
    apply(false);
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    if (moved < 6) {
      setSnap(ORDER[(ORDER.indexOf(snap) + 1) % ORDER.length]!);
      return;
    }
    const projected = visible - velocity * 200; // where it would end up in ~200 ms
    const hs = heights();
    let best: SheetSnap = 'collapsed';
    for (const k of ORDER) if (Math.abs(hs[k] - projected) < Math.abs(hs[best] - projected)) best = k;
    setSnap(best);
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSnap(ORDER[Math.min(2, ORDER.indexOf(snap) + 1)]!);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSnap(ORDER[Math.max(0, ORDER.indexOf(snap) - 1)]!);
    }
  });

  return {
    handle,
    setSnap,
    getSnap: () => snap,
    layout,
    visibleHeight: () => (enabled ? visible : root.offsetHeight),
    enable(on) {
      enabled = on;
      if (!on) {
        root.style.transform = '';
        root.style.height = '';
        root.style.transition = '';
        body.style.maxHeight = '';
        onChange();
      } else layout();
    },
  };
}
