import { MOTION } from '../config';
import { h } from './dom';
import { icon } from './icons';
import { reducedMotion } from './motion';
import { rubberBand } from './motionMath';
import { shouldDismissSheet } from './nativeLogic';

export interface SheetOptions {
  title: string;
  content: Node;
  /** The element that gets focus back on close; defaults to whatever had focus when the sheet opened. */
  opener?: HTMLElement | null;
  onClose?(): void;
}

export interface SheetHandle {
  el: HTMLElement;
  body: HTMLElement;
  close(): void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const open: SheetHandle[] = [];
let uid = 0;

/**
 * A bottom sheet (phone) or centred sheet (iPad, by CSS): dimmed background, a grab handle, swipe down or Esc to close,
 * focus trapped while open and returned to the opener on close, `aria-modal`, at most 92 % of the height.
 */
export function openSheet(o: SheetOptions): SheetHandle {
  const opener = o.opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const titleId = `ns-sheet-title-${++uid}`;
  const body = h('div', { class: 'ns-sheet-body' }, o.content);
  const closeBtn = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Close' }, icon('x', 20));
  const head = h('header', { class: 'ns-sheet-head' }, h('span', { class: 'ns-grab', 'aria-hidden': 'true' }), h('h2', { id: titleId }, o.title), closeBtn);
  const sheet = h('div', { class: 'ns-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' }, head, body);
  const scrim = h('div', { class: 'ns-scrim' });
  const root = h('div', { class: 'ns-sheet-root' }, scrim, sheet);
  let closed = false;

  const handle: SheetHandle = { el: sheet, body, close };
  function close(): void {
    if (closed) return;
    closed = true;
    const i = open.indexOf(handle);
    if (i >= 0) open.splice(i, 1);
    document.removeEventListener('keydown', onKey, true);
    root.dataset.closing = 'true';
    sheet.setAttribute('aria-hidden', 'true');
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    window.setTimeout(() => root.remove(), reducedMotion() ? 0 : MOTION.outMs);
    o.onClose?.();
  }
  function onKey(e: KeyboardEvent): void {
    if (open[open.length - 1] !== handle) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      const items = [...sheet.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === sheet)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
      else if (!sheet.contains(active)) { e.preventDefault(); first.focus(); }
    }
  }

  // swipe down from the handle / title area
  let startY = 0, lastY = 0, lastT = 0, vel = 0, dragging = false;
  head.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    dragging = true;
    startY = lastY = e.clientY;
    lastT = e.timeStamp;
    vel = 0;
    head.setPointerCapture(e.pointerId);
    sheet.style.transition = 'none';
  });
  head.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    vel = (e.clientY - lastY) / Math.max(1, e.timeStamp - lastT);
    lastY = e.clientY;
    lastT = e.timeStamp;
    const dy = e.clientY - startY, tall = sheet.offsetHeight || 1;
    // on a wide screen the sheet is a card in the middle: it keeps its place there while it follows the finger
    const at = document.documentElement.dataset.nav === 'rail' ? 'translate(-50%, -50%) ' : '';
    sheet.style.transform = `${at}translateY(${dy > 0 ? dy : rubberBand(dy, tall) / 8}px)`; // up: it only gives a little
    scrim.style.transition = 'none';
    scrim.style.opacity = String(Math.min(1, Math.max(0.2, 1 - dy / tall))); // the page shows through as it goes
  });
  const endDrag = (e: PointerEvent): void => {
    if (!dragging) return;
    dragging = false;
    const dy = e.clientY - startY;
    sheet.style.transition = '';
    scrim.style.transition = scrim.style.opacity = '';
    void sheet.offsetHeight; // the slide on, or back, starts where the finger left it
    sheet.style.transform = '';
    if (shouldDismissSheet(dy, vel)) close();
  };
  head.addEventListener('pointerup', endDrag);
  head.addEventListener('pointercancel', endDrag);

  scrim.addEventListener('click', close);
  closeBtn.addEventListener('click', close);
  document.addEventListener('keydown', onKey, true);
  open.push(handle);
  document.body.append(root);
  void sheet.offsetHeight; // start the slide-in from the closed position
  root.dataset.open = 'true';
  sheet.focus({ preventScroll: true });
  return handle;
}

/** Closes every open sheet (tests, and page changes). */
export function closeAllSheets(): void {
  for (const s of [...open]) s.close();
}
