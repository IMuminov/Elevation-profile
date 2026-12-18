// Settings → Appearance: night mode, the colour scheme (a sheet with one swatch row per scheme) and the grade colours.
import { SCHEMES, type SchemeId } from '../config';
import { h } from '../ui/dom';
import { row, rowGroup } from '../ui/listRow';
import { openSheet } from '../ui/sheet';
import { resolveGradeColors, resolveScheme, resolveTheme, resolveThemeChoice, setGradeColors, setScheme, setTheme } from '../util/theme';

/** The tokens a swatch strip shows: page, card, text, accent, ok / warning / problem, then the five grade classes. */
const SWATCH_TOKENS = ['--c-bg', '--c-card', '--c-fg', '--c-primary', '--c-ok', '--c-warn', '--c-bad', '--grade-1', '--grade-2', '--grade-3', '--grade-4', '--grade-5'] as const;

/** One strip of a scheme's colours, day or night: the element carries the scheme's own token set. */
const strip = (id: SchemeId, theme: 'light' | 'dark'): HTMLElement =>
  h('span', { class: 'ns-swatches', 'data-scheme': id, 'data-theme': theme, 'data-grades': 'scheme', 'aria-hidden': 'true' },
    ...SWATCH_TOKENS.map((t) => h('span', { class: 'ns-swatch', style: { background: `var(${t})` } })));

function schemeSheet(opener: HTMLElement, onPick: () => void): void {
  const current = resolveScheme();
  const list = h('div', { class: 'ns-schemes', role: 'group', 'aria-label': 'Colour schemes' });
  const sheet = openSheet({ title: 'Colour scheme', content: list, opener });
  for (const s of SCHEMES) {
    list.append(h('button', {
      type: 'button', class: 'ns-scheme', 'aria-pressed': String(s.id === current),
      onclick: () => { setScheme(s.id); onPick(); sheet.close(); },
    },
    h('span', { class: 'ns-scheme-text' }, h('strong', {}, s.name), h('span', {}, s.note)),
    h('span', { class: 'ns-scheme-strips' }, strip(s.id, 'light'), strip(s.id, 'dark'))));
  }
}

export function createAppearanceGroup(): HTMLElement {
  const isDark = (): boolean => (document.documentElement.dataset.theme ?? resolveTheme()) === 'dark';
  const schemeName = (): string => SCHEMES.find((s) => s.id === resolveScheme())?.name ?? '';
  const box = h('div', { class: 'ns-appearance' });
  const draw = (): void => {
    // Match device (the default): day or night as the phone or iPad is set. Night mode picks one by hand, which turns
    // Match device off; turning Match device back on hands it to the device again.
    const follow = row({
      title: 'Match device', subtitle: 'Light or dark, as this phone or iPad is set', icon: 'sun',
      toggle: { checked: resolveThemeChoice() === 'auto', onChange: (on) => setTheme(on ? 'auto' : resolveTheme()) },
    });
    const night = row({ title: 'Night mode', subtitle: 'Darker colours for the cab', icon: 'moon', toggle: { checked: isDark(), onChange: (on) => setTheme(on ? 'dark' : 'light') } });
    const scheme: HTMLElement = row({ title: 'Colour scheme', subtitle: 'Each has a day and a night set', value: schemeName(), onClick: () => schemeSheet(scheme, draw) });
    const grades = row({
      title: 'Classic grade colours', subtitle: 'Green to red, in any scheme',
      toggle: { checked: resolveGradeColors() === 'classic', onChange: (on) => setGradeColors(on ? 'classic' : 'scheme') },
    });
    box.replaceChildren(rowGroup([follow, night, scheme, grades], { heading: 'Appearance' }));
  };
  draw();
  // the theme can also change elsewhere (the device, a test): keep both switches honest
  window.addEventListener('ep:theme', () => {
    const [follow, night] = box.querySelectorAll('[role="switch"]');
    follow?.setAttribute('aria-checked', String(resolveThemeChoice() === 'auto'));
    night?.setAttribute('aria-checked', String(isDark()));
  });
  return box;
}
