import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCHEMES } from '../../../src/config';
import { parseGradeColors, parseScheme } from '../../../src/util/theme';

const css = readFileSync('src/styles/tokens.css', 'utf8');

/** The tokens of one generated block: `[data-scheme='id']` (day) or `[data-scheme='id'][data-theme='dark']` (night). */
function block(id: string, night: boolean): Map<string, string> {
  const sel = night ? `[data-scheme='${id}'][data-theme='dark'] {` : `[data-scheme='${id}'] {`;
  const at = css.indexOf(sel);
  if (at < 0) throw new Error(`no block ${sel}`);
  const body = css.slice(at + sel.length, css.indexOf('}', at));
  return new Map([...body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

const lum = (hex: string): number => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string): number => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const sets = SCHEMES.flatMap((s) => [false, true].map((night) => ({ name: `${s.id} ${night ? 'night' : 'day'}`, id: s.id, night, t: block(s.id, night) })));

describe('colour scheme tokens (src/styles/tokens.css)', () => {
  it('every scheme defines every token, day and night', () => {
    const want = [...sets[0]!.t.keys()].sort();
    expect(want.length).toBeGreaterThan(50);
    for (const s of sets) expect([...s.t.keys()].sort(), s.name).toEqual(want);
  });

  it('the first scheme is also the default (no data-scheme yet)', () => {
    expect(css).toContain(`:root, [data-scheme='${SCHEMES[0].id}'] {`);
  });

  it('text colours reach 4.5:1 on the page, card, panel and field', () => {
    for (const s of sets) {
      for (const fg of ['c-fg', 'c-muted', 'c-primary', 'c-ok', 'c-warn', 'c-bad']) {
        for (const bg of ['c-bg', 'c-card', 'c-panel', 'c-field']) {
          expect(contrast(s.t.get(fg)!, s.t.get(bg)!), `${s.name}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(s.t.get('c-on-primary')!, s.t.get('c-primary')!), `${s.name}: on-primary`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.t.get('c-nav-fg')!, s.t.get('c-nav-bg')!), `${s.name}: nav label`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.t.get('c-nav-on')!, s.t.get('c-nav-bg')!), `${s.name}: nav selected`).toBeGreaterThanOrEqual(4.5);
      for (const k of ['measured', 'estimated', 'entered']) {
        expect(contrast(s.t.get(`tag-${k}-fg`)!, s.t.get(`tag-${k}-bg`)!), `${s.name}: tag ${k}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('grade classes run mild to severe by lightness (readable without hue), except the classic green-to-red of Paper', () => {
    for (const s of sets.filter((x) => x.id !== 'paper')) {
      const L = [1, 2, 3, 4, 5].map((k) => lum(s.t.get(`grade-${k}`)!));
      const steps = L.slice(1).map((v, i) => v - L[i]!);
      const oneWay = steps.every((d) => d < 0) || steps.every((d) => d > 0);
      expect(oneWay, `${s.name}: ${L.map((v) => v.toFixed(2)).join(' ')}`).toBe(true);
      // neighbours differ enough to tell apart
      L.slice(1).forEach((v, i) => expect((Math.max(v, L[i]!) + 0.05) / (Math.min(v, L[i]!) + 0.05), `${s.name}: step ${i + 1}`).toBeGreaterThanOrEqual(1.25));
      // the steepest class stands out from the page
      expect(contrast(s.t.get('grade-5')!, s.t.get('c-bg')!), `${s.name}: steepest on page`).toBeGreaterThanOrEqual(3);
    }
  });

  it('climb and descent differ, and each from flat', () => {
    for (const s of sets) {
      const c = s.t.get('grade-climb')!, d = s.t.get('grade-descent')!, f = s.t.get('grade-flat')!;
      expect(c, s.name).not.toBe(d);
      expect(contrast(c, f), `${s.name}: climb vs flat`).toBeGreaterThanOrEqual(1.5);
      expect(contrast(d, f), `${s.name}: descent vs flat`).toBeGreaterThanOrEqual(1.5);
    }
  });

  it('only Ink hatches the steepest class; classic grade colours are offered in any scheme', () => {
    for (const s of sets) expect(s.t.get('grade-hatch'), s.name).toBe(s.id === 'ink' ? '1' : '0');
    expect(css).toContain("[data-grades='classic'] {");
  });
});

describe('stored appearance choices', () => {
  it('a known scheme id is kept; anything else is the default', () => {
    expect(parseScheme('paper')).toBe('paper');
    expect(parseScheme('ink')).toBe('ink');
    expect(parseScheme(null)).toBe('instrument');
    expect(parseScheme('sandstone')).toBe('instrument');
  });
  it('grade colours follow the scheme unless classic was chosen', () => {
    expect(parseGradeColors('classic')).toBe('classic');
    expect(parseGradeColors(null)).toBe('scheme');
    expect(parseGradeColors('x')).toBe('scheme');
  });
});
