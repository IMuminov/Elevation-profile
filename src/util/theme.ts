// The look of the app: day or night (`ep:appearance`: follow the device, or day or night by hand), a colour scheme (`ep:scheme`) and the grade colours (`ep:grades`).
// <html data-theme data-scheme data-grades> selects the token set in src/styles/tokens.css.
import { GRADE_COLOR_MODES, SCHEMES, THEME_KEYS, type GradeColorMode, type SchemeId } from '../config';

export type Theme = 'light' | 'dark';
/** What the owner chose: follow the device (`auto`), or always day or always night. */
export type ThemeChoice = 'auto' | Theme;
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

/** The stored choice; anything else (nothing stored, an unknown value) follows the device. */
export function resolveThemeChoice(): ThemeChoice {
  const s = stored(THEME_KEYS.theme);
  return s === 'dark' || s === 'light' ? s : 'auto';
}

const DARK_QUERY = '(prefers-color-scheme: dark)';
/** The phone's or iPad's own setting (light when the browser cannot tell). */
export function deviceTheme(): Theme {
  try {
    return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Day or night now: the stored choice, else the device's setting. */
export function resolveTheme(): Theme {
  const c = resolveThemeChoice();
  return c === 'auto' ? deviceTheme() : c;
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

export function saveTheme(choice: ThemeChoice): void {
  store(THEME_KEYS.theme, choice);
}

/** Value of a CSS custom property on :root (for canvas drawing). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

const repaint = (): void => { window.dispatchEvent(new Event('ep:theme')); };

/** Applies and remembers a choice (`auto` follows the device), and tells the map and the chart to repaint. */
export function setTheme(choice: ThemeChoice): void {
  saveTheme(choice);
  applyTheme(resolveTheme());
  repaint();
}

/** While the choice is `auto`, switches day/night the moment the phone or iPad does (its own dark mode, or its
    automatic sunset switch). Call once at start-up; returns the stop function. */
export function followDeviceTheme(): () => void {
  let mq: MediaQueryList;
  try { mq = window.matchMedia(DARK_QUERY); } catch { return () => undefined; }
  const onChange = (): void => {
    if (resolveThemeChoice() !== 'auto') return;
    const next = resolveTheme();
    if (document.documentElement.dataset.theme === next) return;
    applyTheme(next);
    repaint();
  };
  mq.addEventListener('change', onChange);
  // a phone that was asleep in the cab can miss the change event: look again when the app comes back
  document.addEventListener('visibilitychange', onChange);
  return () => { mq.removeEventListener('change', onChange); document.removeEventListener('visibilitychange', onChange); };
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
