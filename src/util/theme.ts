// The look of the app: day or night (`ep:theme`), a colour scheme (`ep:scheme`) and the grade colours (`ep:grades`).
// <html data-theme data-scheme data-grades> selects the token set in src/styles/tokens.css.
import { GRADE_COLOR_MODES, SCHEMES, THEME_KEYS, type GradeColorMode, type SchemeId } from '../config';

export type Theme = 'light' | 'dark';
export type { GradeColorMode, SchemeId };

/** A stored scheme id, or the default for anything else (nothing stored, an id from a newer version). */
export function parseScheme(value: string | null | undefined): SchemeId {
  return SCHEMES.find((s) => s.id === value)?.id ?? SCHEMES[0].id;
}

/** A stored grade-colour choice, or "follow the scheme". */
export function parseGradeColors(value: string | null | undefined): GradeColorMode {
  return GRADE_COLOR_MODES.find((m) => m === value) ?? 'scheme';
}

const stored = (key: string): string | null => {
  try { return localStorage.getItem(key); } catch { return null; }
};
const store = (key: string, value: string): void => {
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
};

/** Stored choice, else the system appearance, else light. */
export function resolveTheme(): Theme {
  const s = stored(THEME_KEYS.theme);
  if (s === 'dark' || s === 'light') return s;
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}
export const resolveScheme = (): SchemeId => parseScheme(stored(THEME_KEYS.scheme));
export const resolveGradeColors = (): GradeColorMode => parseGradeColors(stored(THEME_KEYS.grades));

// index.html has an inline copy of applyTheme() that runs before the stylesheet paints (no flash of the default set).
export function applyTheme(theme: Theme = resolveTheme()): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.scheme = resolveScheme();
  root.dataset.grades = resolveGradeColors();
  syncThemeColor();
}

/** The browser bar (<meta name="theme-color">) takes the page colour of the current scheme, day or night. */
export function syncThemeColor(): void {
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = cssVar('--c-bg');
  if (meta && bg) meta.setAttribute('content', bg);
}

export function saveTheme(theme: Theme): void {
  store(THEME_KEYS.theme, theme);
}

/** Value of a CSS custom property on :root (for canvas drawing). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const repaint = (): void => { window.dispatchEvent(new Event('ep:theme')); };

/** Applies and remembers a theme, and tells the map and the chart to repaint. */
export function setTheme(theme: Theme): void {
  saveTheme(theme);
  applyTheme(theme);
  repaint();
}

/** Applies and remembers a colour scheme; day or night stays as it is. */
export function setScheme(scheme: SchemeId): void {
  store(THEME_KEYS.scheme, scheme);
  document.documentElement.dataset.scheme = scheme;
  syncThemeColor();
  repaint();
}

/** Grade colours: the scheme's own, or the classic green-to-red in any scheme. */
export function setGradeColors(mode: GradeColorMode): void {
  store(THEME_KEYS.grades, mode);
  document.documentElement.dataset.grades = mode;
  repaint();
}
