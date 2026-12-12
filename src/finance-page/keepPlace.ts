// Keeps the reader's place across a rebuild of a page's content: which control had focus (found again by its data id,
// its load, its label, …) and how far the page and its scrolling parents were scrolled. DOM only, no state.

/** Attributes that name a control well enough to find it again after a rebuild, best first. */
const KEYS = ['id', 'data-id', 'data-load', 'aria-controls', 'aria-label', 'name'] as const;

const quote = (v: string): string => `"${v.replace(/["\\]/g, '\\$&')}"`;

/** A selector for `el` inside `root` and its index among the matches; null when it has nothing to go by. Exported for tests. */
export function focusKey(root: ParentNode, el: Element): { selector: string; index: number } | null {
  const tag = el.tagName.toLowerCase();
  const attr = KEYS.find((k) => el.hasAttribute(k));
  const cls = el.classList[0];
  const selector = attr ? `${tag}[${attr}=${quote(el.getAttribute(attr)!)}]` : cls ? `${tag}.${cls.replace(/[^\w-]/g, '\\$&')}` : null;
  if (!selector) return null;
  const index = [...root.querySelectorAll(selector)].indexOf(el);
  return index < 0 ? null : { selector, index };
}

/**
 * Notes the focus inside `root` and the scroll of `root` and its parents; the returned function puts them back (call it
 * right after `root`'s content was rebuilt). Focus is put back only when the rebuild dropped it.
 */
export function rememberPlace(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  const active = doc.activeElement;
  const key = active && active !== root && root.contains(active) ? focusKey(root, active) : null;
  const scrolls: [Element, number][] = [];
  for (let el: Element | null = root; el; el = el.parentElement) if (el.scrollTop) scrolls.push([el, el.scrollTop]);
  const win = doc.defaultView;
  const winY = win?.scrollY ?? 0;
  return () => {
    for (const [el, top] of scrolls) if (el.isConnected && el.scrollTop !== top) el.scrollTop = top;
    if (win && win.scrollY !== winY) win.scrollTo(win.scrollX, winY);
    const now = doc.activeElement;
    if (!key || (now && now !== doc.body && root.contains(now))) return;
    const els = root.querySelectorAll<HTMLElement>(key.selector);
    (els[key.index] ?? els[0])?.focus({ preventScroll: true });
  };
}
