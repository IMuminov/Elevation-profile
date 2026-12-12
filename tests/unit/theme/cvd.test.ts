// Colour-blind safety of the grade and chart colours (design Part 9 step 6, audit §2): simulated deuteranopia and
// protanopia (Machado 2009) must keep climb apart from descent, the chart's two diverging poles apart, and the five
// steepness classes in order and distinct.
import { describe, expect, it } from 'vitest';
import { SCHEMES } from '../../../src/config';
import { block, deltaE, lab, tokensCss, type Vision } from './colour';

const css = tokensCss();
const sets = SCHEMES.flatMap((s) => [false, true].map((night) => ({ name: `${s.id} ${night ? 'night' : 'day'}`, id: s.id, t: block(css, s.id, night) })));
const VISIONS: Vision[] = ['normal', 'deutan', 'protan'];
/** ΔE76 that two marks next to each other must keep: clearly different, not just barely. */
const OPPOSED_MIN = 30;
const STEP_MIN = 10;

describe('colour-blind safety of the scheme colours', () => {
  it('the simulation is sane: red and green merge for a deuteranope, black and white never do', () => {
    expect(deltaE('#ff0000', '#00ff00', 'normal')).toBeGreaterThan(100);
    expect(deltaE('#d03030', '#7a7a00', 'deutan')).toBeLessThan(deltaE('#d03030', '#7a7a00', 'normal') / 2);
    for (const v of VISIONS) expect(deltaE('#000000', '#ffffff', v)).toBeGreaterThan(99);
  });

  it(`climb and descent stay apart (ΔE ≥ ${OPPOSED_MIN}) with normal, deutan and protan vision`, () => {
    for (const s of sets) for (const v of VISIONS) {
      const d = deltaE(s.t.get('grade-climb')!, s.t.get('grade-descent')!, v);
      expect(d, `${s.name} ${v}: climb ${s.t.get('grade-climb')} vs descent ${s.t.get('grade-descent')}`).toBeGreaterThanOrEqual(OPPOSED_MIN);
    }
  });

  it(`the chart's main series and its negative pole stay apart (viz-1 vs viz-neg, ΔE ≥ ${OPPOSED_MIN})`, () => {
    for (const s of sets) for (const v of VISIONS) {
      const d = deltaE(s.t.get('viz-1')!, s.t.get('viz-neg')!, v);
      expect(d, `${s.name} ${v}: ${s.t.get('viz-1')} vs ${s.t.get('viz-neg')}`).toBeGreaterThanOrEqual(OPPOSED_MIN);
    }
  });

  it(`the five steepness classes stay in lightness order and ΔE ≥ ${STEP_MIN} apart (every scheme but Paper's classic hues)`, () => {
    for (const s of sets.filter((x) => x.id !== 'paper')) for (const v of VISIONS) {
      const g = [1, 2, 3, 4, 5].map((k) => s.t.get(`grade-${k}`)!);
      const L = g.map((c) => lab(c, v)[0]);
      const steps = L.slice(1).map((x, i) => x - L[i]!);
      expect(steps.every((d) => d < 0) || steps.every((d) => d > 0), `${s.name} ${v}: L* ${L.map((x) => x.toFixed(0)).join(' ')}`).toBe(true);
      g.slice(1).forEach((c, i) => expect(deltaE(g[i]!, c, v), `${s.name} ${v}: step ${i + 1}→${i + 2}`).toBeGreaterThanOrEqual(STEP_MIN));
    }
  });
});
