// @vitest-environment jsdom
// index.html's inline script sets day/night, scheme and grade colours before the stylesheet paints (no flash of the
// default set), and the browser bar colour. It repeats src/util/theme.ts and the generator, so these must agree.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCHEMES, THEME_KEYS } from '../../../src/config';
import { applyGlass } from '../../../src/util/glass';
import { THEME_COLORS } from '../../../scripts/make-tokens.mjs';
import { applyTheme, followDeviceTheme, resolveGradeColors, resolveScheme, resolveTheme, resolveThemeChoice, setScheme, setTheme } from '../../../src/util/theme';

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
    ['night + Carnival + classic', { 'ep:appearance': 'dark', 'ep:scheme': 'carnival', 'ep:grades': 'classic' }, false],
    ['day stored beats a dark system', { 'ep:appearance': 'light', 'ep:scheme': 'ink' }, true],
    ['Match device stored, dark system', { 'ep:appearance': 'auto' }, true],
    ['a night from before Match device does not stop the device being followed', { 'ep:theme': 'dark' }, false],
    ['unknown values', { 'ep:appearance': 'sepia', 'ep:scheme': 'constructor', 'ep:grades': 'x' }, true],
  ];
  for (const [name, stored, dark] of cases) {
    it(`sets what theme.ts would: ${name}`, () => {
      boot(stored, dark);
      expect(attrs()).toEqual([resolveTheme(), resolveScheme(), resolveGradeColors()]);
      expect(bar()).toBe(THEME_COLORS[resolveScheme()]![resolveTheme() === 'dark' ? 1 : 0]);
    });
  }
});

describe('Liquid Glass before the first paint', () => {
  const cases: [string, Record<string, string>][] = [
    ['nothing stored', {}], ['on, clear', { 'ep:glass': 'on', 'ep:glass-clear': '80' }], ['fully tinted', { 'ep:glass': 'on', 'ep:glass-clear': '0' }],
    ['off keeps its clearness', { 'ep:glass': 'off', 'ep:glass-clear': '20' }], ['a bad number', { 'ep:glass': 'on', 'ep:glass-clear': '999' }],
  ];
  for (const [name, stored] of cases) {
    it(`sets what glass.ts would: ${name}`, () => {
      delete root.dataset.glass;
      boot(stored);
      const now = [root.dataset.glass, root.style.getPropertyValue('--lg-k')];
      applyGlass();
      expect(now).toEqual([root.dataset.glass, root.style.getPropertyValue('--lg-k')]);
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

describe('Match device: day or night follows the phone or iPad while the choice is auto', () => {
  function fakeDevice(dark: boolean) {
    const listeners = new Set<() => void>();
    const mq = { get matches() { return dark; }, media: '', addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
    vi.stubGlobal('matchMedia', () => mq);
    return { flip(next: boolean) { dark = next; for (const f of listeners) f(); }, count: () => listeners.size };
  }

  it('nothing stored follows the device, and switches the moment the device does (one repaint each)', () => {
    localStorage.clear();
    const device = fakeDevice(false);
    applyTheme();
    expect(resolveThemeChoice()).toBe('auto');
    expect(root.dataset.theme).toBe('light');
    const repaints = vi.fn();
    window.addEventListener('ep:theme', repaints);
    const stop = followDeviceTheme();
    device.flip(true);
    expect(root.dataset.theme).toBe('dark');
    device.flip(true); // no change, no repaint
    device.flip(false);
    expect(root.dataset.theme).toBe('light');
    expect(repaints).toHaveBeenCalledTimes(2);
    stop();
    expect(device.count()).toBe(0);
    window.removeEventListener('ep:theme', repaints);
  });

  it('a day or night picked by hand stays put when the device changes; Match device hands it back', () => {
    localStorage.clear();
    const device = fakeDevice(false);
    const stop = followDeviceTheme();
    setTheme('light');
    device.flip(true);
    expect(root.dataset.theme).toBe('light');
    setTheme('auto');
    expect(root.dataset.theme).toBe('dark');
    expect(localStorage.getItem(THEME_KEYS.theme)).toBe('auto');
    stop();
  });
});
