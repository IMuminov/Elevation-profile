export type Theme = 'light' | 'dark';

const KEY = 'ep:theme';

/** Stored choice, else the system appearance, else light. */
export function resolveTheme(): Theme {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    /* storage unavailable */
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyTheme(theme: Theme = resolveTheme()): void {
  document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: Theme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* ignore */
  }
}

/** Value of a CSS custom property on :root (for canvas drawing). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Applies and remembers a theme, and tells the map and the chart to repaint. */
export function setTheme(theme: Theme): void {
  applyTheme(theme);
  saveTheme(theme);
  window.dispatchEvent(new Event('ep:theme'));
}
