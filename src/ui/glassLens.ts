// The bent edge of Liquid Glass: each small glass control gets an SVG filter made for its own size, used by the
// `backdrop-filter` in src/styles/glass.css through `--lg-lens`. Only Chromium (the Android app, Chrome) can filter a
// backdrop with SVG; elsewhere the variable stays unset and the same controls are frosted glass without the bend.
import { GLASS } from '../config';
import { lensPixels } from './lensMap';

const SVG = 'http://www.w3.org/2000/svg';

/** Chrome on Android, Windows or Mac and Android's WebView; not Chrome on iPhone or iPad, which is Safari inside. */
export const canBend = (ua: string): boolean => /\bChrome\/\d/.test(ua);

interface Lens { filter: SVGFilterElement; key: string }

function el(name: string, attrs: Record<string, string | number>, ...kids: SVGElement[]): SVGElement {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

function mapImage(w: number, h: number, r: number, bezel: number): string | null {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(lensPixels(w, h, r, bezel), w, h), 0, 0);
  return c.toDataURL('image/png');
}

/** Starts watching the page; does nothing while Liquid Glass is off. */
export function mountGlassLens(ua: string = navigator.userAgent): void {
  if (!canBend(ua) || typeof ResizeObserver !== 'function') return;
  const root = document.documentElement;
  const defs = el('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' });
  const lenses = new Map<HTMLElement, Lens>();
  let nextId = 0;
  let queued = false;

  const drop = (e: HTMLElement): void => {
    const l = lenses.get(e);
    if (!l) return;
    l.filter.remove();
    lenses.delete(e);
    sizes.unobserve(e);
    e.style.removeProperty('--lg-lens');
  };
  const fit = (e: HTMLElement): void => {
    const w = e.offsetWidth, h = e.offsetHeight;
    const l = lenses.get(e);
    if (!l || w === 0 || h === 0) return; // hidden: made when it shows (the observer fires then)
    const r = Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0, w / 2, h / 2);
    const clear = Number(root.style.getPropertyValue('--lg-k')) || 0;
    const key = `${w}x${h}x${r}x${clear}`;
    if (l.key === key) return;
    l.key = key;
    const bezel = Math.min(GLASS.bezelPx, Math.min(w, h) * GLASS.bezelShare);
    const href = w * h <= GLASS.lensMaxPx2 ? mapImage(w, h, r, bezel) : null;
    if (!href) { e.style.removeProperty('--lg-lens'); return; }
    // the clearer the glass, the more it bends
    l.filter.replaceChildren(
      el('feImage', { href, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'm' }),
      el('feDisplacementMap', { in: 'SourceGraphic', in2: 'm', scale: GLASS.shiftPx * (0.4 + 0.6 * clear), xChannelSelector: 'R', yChannelSelector: 'G' }),
    );
    e.style.setProperty('--lg-lens', `url(#${l.filter.id})`);
  };
  const sizes = new ResizeObserver((entries) => { for (const x of entries) if (x.target instanceof HTMLElement) fit(x.target); });

  const scan = (): void => {
    queued = false;
    const on = root.dataset.glass === 'on';
    const now = new Set(on ? document.querySelectorAll<HTMLElement>(GLASS.lensSelector) : []);
    for (const e of [...lenses.keys()]) if (!now.has(e)) drop(e);
    for (const e of now) {
      if (lenses.has(e)) { fit(e); continue; }
      const filter = el('filter', { id: `lg-lens-${++nextId}`, x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB' }) as SVGFilterElement;
      defs.append(filter);
      lenses.set(e, { filter, key: '' });
      sizes.observe(e); // also calls fit() the first time
    }
  };
  const queue = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(scan);
  };
  const added = new MutationObserver(queue);
  const follow = (): void => {
    added.disconnect();
    // class: a panel that folds into its pill becomes a lens, one that opens stops being one
    if (root.dataset.glass === 'on') added.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    queue();
  };
  document.body.append(defs);
  window.addEventListener('ep:glass', follow);
  follow();
}
