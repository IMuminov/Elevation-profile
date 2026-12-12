// A place on the Today page whose content is rebuilt only when its key changes. A rebuild hands the keyboard focus back
// to the control with the same `data-fkey`, so the 30 s clock and the bot's polls never drop focus or the screen reader.
import { h } from '../ui/dom';

export interface Slot {
  el: HTMLElement;
  /** Rebuilds the content when `key` differs from the last one; true when it did. */
  show(key: string, build: () => Node | null): boolean;
}

/** The focus key of the focused control inside `root`, if any. */
export function focusKeyIn(root: HTMLElement): string | null {
  const a = document.activeElement;
  if (!(a instanceof HTMLElement) || !root.contains(a)) return null;
  return a.closest<HTMLElement>('[data-fkey]')?.dataset.fkey ?? null;
}

/** Focuses the control with this focus key inside `root`; false when there is none. */
export function restoreFocus(root: HTMLElement, key: string): boolean {
  for (const el of root.querySelectorAll<HTMLElement>('[data-fkey]')) {
    if (el.dataset.fkey === key) { el.focus(); return true; }
  }
  return false;
}

export function createSlot(): Slot {
  const el = h('div', { class: 'td-slot' });
  let current: string | null = null;
  return {
    el,
    show(key, build) {
      if (key === current) return false;
      current = key;
      const fkey = focusKeyIn(el);
      const node = build();
      if (node) el.replaceChildren(node);
      else el.replaceChildren();
      if (fkey !== null) restoreFocus(el, fkey);
      return true;
    },
  };
}
