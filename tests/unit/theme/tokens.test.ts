import { describe, expect, it } from 'vitest';
import { SCHEMES } from '../../../src/config';
import { parseGradeColors, parseScheme } from '../../../src/util/theme';
import { buildTokensCss } from '../../../scripts/make-tokens.mjs';
import { block as blockOf, contrast, lum, over, tokensCss } from './colour';

const css = tokensCss();
const block = (id: string, night: boolean): Map<string, string> => blockOf(css, id, night);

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

  it('tokens.css is exactly what scripts/make-tokens.mjs writes (no hand edits)', () => {
    expect(buildTokensCss() === css, 'run: node scripts/make-tokens.mjs').toBe(true);
  });

  it('text colours reach 4.5:1 on every surface text sits on: page, card, panel, field, hover, selection and banners', () => {
    for (const s of sets) {
      const t = (k: string): string => s.t.get(k)!;
      const surfaces: Record<string, string> = {
        'c-bg': t('c-bg'), 'c-card': t('c-card'), 'c-panel': t('c-panel'), 'c-field': t('c-field'), 'c-field-hover': t('c-field-hover'),
        // the selected route card, pressed chips, the net total: a translucent accent over what is under it
        'c-primary-soft over card': over(t('c-primary-soft'), t('c-card')),
        'c-primary-soft over bg': over(t('c-primary-soft'), t('c-bg')),
        'c-primary-soft over panel': over(t('c-primary-soft'), t('c-panel')),
        'c-nav-on-bg over nav': over(t('c-nav-on-bg'), t('c-nav-bg')),
        'c-warn-bg': t('c-warn-bg'), 'c-bad-bg': t('c-bad-bg'),
      };
      for (const fg of ['c-fg', 'c-muted', 'c-primary', 'c-ok', 'c-warn', 'c-bad']) {
        for (const [bg, colour] of Object.entries(surfaces)) {
          if (bg.startsWith('c-nav-on-bg')) continue;
          expect(contrast(t(fg), colour), `${s.name}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(t('c-nav-on'), surfaces['c-nav-on-bg over nav']!), `${s.name}: nav selected label on its pill`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('c-on-primary'), t('c-primary')), `${s.name}: on-primary`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('c-on-primary'), t('c-primary-hover')), `${s.name}: on-primary, hovered`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('c-on-start'), t('c-start')), `${s.name}: route start label`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t('c-on-end'), t('c-end')), `${s.name}: route end label`).toBeGreaterThanOrEqual(4.5);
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

  it('only Ink hatches the steepest class and marks climb and descent with ▲/▼', () => {
    for (const s of sets) {
      expect(s.t.get('grade-hatch'), s.name).toBe(s.id === 'ink' ? '1' : '0');
      expect(s.t.get('grade-marks'), s.name).toBe(s.id === 'ink' ? '1' : '0');
    }
  });

  it('Ink stays without hue at the route ends too; Carnival draws its route in violet, day and night', () => {
    const grey = (hex: string): boolean => /^#(..)\1\1$/i.test(hex);
    for (const s of sets.filter((x) => x.id === 'ink')) for (const k of ['c-start', 'c-end', 'map-route']) expect(grey(s.t.get(k)!), `${s.name} ${k}`).toBe(true);
    for (const s of sets.filter((x) => x.id === 'carnival')) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.t.get('map-route')!.slice(i, i + 2), 16)) as [number, number, number];
      expect(b > r && r > g, `${s.name}: ${s.t.get('map-route')}`).toBe(true);
    }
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
