// @vitest-environment jsdom
// index.html's inline script sets day/night, scheme and grade colours before the stylesheet paints (no flash of the
// default set), and the browser bar colour. It repeats src/util/theme.ts and the generator, so these must agree.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCHEMES, THEME_KEYS } from '../../../src/config';
import { THEME_COLORS } from '../../../scripts/make-tokens.mjs';
import { applyTheme, resolveGradeColors, resolveScheme, resolveTheme, setScheme } from '../../../src/util/theme';

const html = readFileSync('index.html', 'utf8');
const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '';
const root = document.documentElement;

function boot(stored: Record<string, string>, systemDark = false): void {
  localStorage.clear();
  for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: systemDark && q.includes('dark'), media: q }));
  for (const a of ['data-theme', 'data-scheme', 'data-grades']) root.removeAttribute(a);
  document.head.innerHTML = '<meta name="theme-color" content="#000000">';
  new Function(script)();
}
const attrs = () => [root.dataset.theme, root.dataset.scheme, root.dataset.grades];
const bar = () => document.querySelector('meta[name="theme-color"]')!.getAttribute('content');

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe('the inline theme bootstrap in index.html', () => {
  it('is there, in <head>, before the app module', () => {
    expect(script).toContain('data-scheme');
    expect(html.indexOf(script)).toBeLessThan(html.indexOf('</head>'));
    expect(html.indexOf(script)).toBeLessThan(html.indexOf('src/main.ts'));
  });

  it('reads the same localStorage keys as src/config.ts THEME_KEYS', () => {
    const keys = [...script.matchAll(/get\('([^']+)'\)/g)].map((m) => m[1]).sort();
    expect(keys).toEqual(Object.values(THEME_KEYS).sort());
  });

  it("carries every scheme's page colours, as the generator has them, and no other scheme", () => {
    const copy = JSON.parse(/var C = (\{.*?\});/.exec(script)![1]!) as unknown;
    expect(copy).toEqual(THEME_COLORS);
    expect(Object.keys(THEME_COLORS)).toEqual(SCHEMES.map((s) => s.id));
    expect(html).toContain(`<meta name="theme-color" content="${THEME_COLORS[SCHEMES[0].id]![0]}" />`);
  });

  const cases: Array<[string, Record<string, string>, boolean]> = [
    ['nothing stored, light system', {}, false],
    ['nothing stored, dark system', {}, true],
    ['night + Carnival + classic', { 'ep:theme': 'dark', 'ep:scheme': 'carnival', 'ep:grades': 'classic' }, false],
    ['day stored beats a dark system', { 'ep:theme': 'light', 'ep:scheme': 'ink' }, true],
    ['unknown values', { 'ep:theme': 'sepia', 'ep:scheme': 'constructor', 'ep:grades': 'x' }, true],
  ];
  for (const [name, stored, dark] of cases) {
    it(`sets what theme.ts would: ${name}`, () => {
      boot(stored, dark);
      expect(attrs()).toEqual([resolveTheme(), resolveScheme(), resolveGradeColors()]);
      expect(bar()).toBe(THEME_COLORS[resolveScheme()]![resolveTheme() === 'dark' ? 1 : 0]);
    });
  }
});

describe('theme.ts keeps the browser bar colour in step', () => {
  it('applyTheme and setScheme copy the page colour into <meta name="theme-color">', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000">';
    root.style.setProperty('--c-bg', '#0b0a08');
    applyTheme('dark');
    expect(bar()).toBe('#0b0a08');
    root.style.setProperty('--c-bg', '#f2f7ff');
    setScheme('carnival');
    expect(bar()).toBe('#f2f7ff');
    root.style.removeProperty('--c-bg');
  });
});
