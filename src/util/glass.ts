// Liquid Glass (owner, 2026-12-25): on or off (`ep:glass`) and how clear it is (`ep:glass-clear`, 0–100), on top of
// whichever colour scheme is chosen. <html data-glass="on" style="--lg-k: 0…1"> selects the looks in src/styles/glass.css.
import { GLASS, THEME_KEYS } from '../config';

/** A stored clearness, or the start value for anything that is not a number from 0 to 100. */
export function parseClear(value: string | null | undefined): number {
  if (value === null || value === undefined || !/^\d{1,3}$/.test(value)) return GLASS.clearStart;
  const n = Number(value);
  return n <= 100 ? n : GLASS.clearStart;
}

const stored = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const store = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable: lasts until the page closes */ }
};

export const glassOn = (): boolean => stored(THEME_KEYS.glass) === 'on';
export const glassClear = (): number => parseClear(stored(THEME_KEYS.glassClear));

// index.html has an inline copy of applyGlass() that runs before the stylesheet paints.
export function applyGlass(on: boolean = glassOn(), clear: number = glassClear()): void {
  const root = document.documentElement;
  if (on) root.dataset.glass = 'on';
  else delete root.dataset.glass;
  root.style.setProperty('--lg-k', String(clear / 100));
  window.dispatchEvent(new Event('ep:glass'));
}

export function setGlass(on: boolean): void {
  store(THEME_KEYS.glass, on ? 'on' : 'off');
  applyGlass(on);
}

export function setGlassClear(clear: number): void {
  store(THEME_KEYS.glassClear, String(clear));
  applyGlass(glassOn(), clear);
}
