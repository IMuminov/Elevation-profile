// Keeps a one-line text inside its box: the font steps down from `max` px (never under `min`) until the text fits
// the width the layout gives its box (owner, 2026-12-17: a four-digit fuel cost, a long week line). The box (the
// element itself, or a row it sits in with an icon) must not get its width from the text, or shrinking would move it.
export function fitSize(textWidth: number, boxWidth: number, max: number, min: number): number {
  if (!(textWidth > boxWidth) || boxWidth <= 0) return max;
  // a little under the exact ratio: glyph widths do not scale quite linearly with the size
  return Math.max(min, Math.floor(((max * boxWidth) / textWidth) * 0.98 * 2) / 2);
}

/** Fits `el`'s text into `box` (by default `el`) now and whenever the box's width changes. */
export function fitText(el: HTMLElement, max: number, min: number, box: HTMLElement = el): void {
  let width = -1;
  const fit = (): void => {
    const w = box.clientWidth;
    if (w === width) return;
    width = w;
    el.style.fontSize = `${max}px`;
    const over = box.scrollWidth - w;
    if (over <= 0) return;
    // only the text grows with its size: the rest of the box (an icon, a gap) stays
    const text = el.scrollWidth;
    const size = fitSize(text, text - over, max, min);
    if (size !== max) el.style.fontSize = `${size}px`;
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(fit).observe(box);
  // the web font arriving changes the text's width, not the box's
  void document.fonts?.ready.then(() => { width = -1; fit(); });
}
