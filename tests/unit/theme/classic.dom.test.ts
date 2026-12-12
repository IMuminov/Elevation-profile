// @vitest-environment jsdom
// Settings → Grade colours → classic must win over every scheme, by day and by night (audit B3: the night blocks
// out-weighed it). A small cascade over the generated rules: the matching rule of highest specificity wins, then the
// later one.
import { describe, expect, it } from 'vitest';
import { SCHEMES } from '../../../src/config';
import { CLASSIC } from '../../../scripts/make-tokens.mjs';
import { block, tokensCss } from './colour';

interface Rule { selectors: string[]; decls: Map<string, string>; order: number }

function parse(css: string): Rule[] {
  const rules: Rule[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of text.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const decls = new Map([...m[2]!.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((d) => [d[1]!, d[2]!.trim()]));
    rules.push({ selectors: m[1]!.split(',').map((s) => s.trim()), decls, order: rules.length });
  }
  return rules;
}

/** Specificity of the selector forms the generator writes: attribute selectors and :root (a :not counts its argument). */
const specificity = (sel: string): number => (sel.match(/\[/g)?.length ?? 0) + (sel.match(/:root/g)?.length ?? 0);

function resolve(rules: Rule[], el: Element, prop: string): string | undefined {
  let best: { spec: number; order: number; value: string } | undefined;
  for (const r of rules) {
    const value = r.decls.get(prop);
    if (value === undefined) continue;
    for (const sel of r.selectors) {
      if (!el.matches(sel)) continue;
      const spec = specificity(sel);
      if (!best || spec > best.spec || (spec === best.spec && r.order > best.order)) best = { spec, order: r.order, value };
    }
  }
  return best?.value;
}

const css = tokensCss();
const rules = parse(css);
const root = document.documentElement;
const CLASSIC_SIGNED = {
  day: { '--grade-descent': '#1f5fbf', '--grade-climb': '#c62828' },
  night: { '--grade-descent': '#6ea8ff', '--grade-climb': '#ff7b72' },
};

describe('classic grade colours (tokens.css cascade)', () => {
  for (const { id } of SCHEMES) for (const night of [false, true]) {
    it(`${id} ${night ? 'night' : 'day'}: classic replaces the five steepness colours, the hatch, the marks and climb/descent`, () => {
      root.setAttribute('data-scheme', id);
      root.setAttribute('data-theme', night ? 'dark' : 'light');
      root.setAttribute('data-grades', 'classic');
      CLASSIC.forEach((c, i) => expect(resolve(rules, root, `--grade-${i + 1}`), `--grade-${i + 1}`).toBe(c));
      expect(resolve(rules, root, '--grade-hatch')).toBe('0');
      expect(resolve(rules, root, '--grade-marks')).toBe('0');
      for (const [k, v] of Object.entries(CLASSIC_SIGNED[night ? 'night' : 'day'])) expect(resolve(rules, root, k), k).toBe(v);

      // following the scheme gives the scheme's own set back
      root.setAttribute('data-grades', 'scheme');
      const own = block(css, id, night);
      for (const k of ['grade-1', 'grade-5', 'grade-hatch', 'grade-climb', 'grade-descent', 'c-bg']) expect(resolve(rules, root, `--${k}`), k).toBe(own.get(k));
    });
  }

  it('a Settings swatch shows its own scheme even when the app is in classic', () => {
    root.setAttribute('data-grades', 'classic');
    const sw = document.createElement('span');
    Object.entries({ 'data-scheme': 'ink', 'data-theme': 'dark', 'data-grades': 'scheme' }).forEach(([k, v]) => sw.setAttribute(k, v));
    root.append(sw);
    expect(resolve(rules, sw, '--grade-5')).toBe(block(css, 'ink', true).get('grade-5'));
    sw.remove();
  });
});
