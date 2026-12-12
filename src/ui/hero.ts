import { h } from './dom';
import { barShares } from './nativeLogic';

export interface HeroBarSegment {
  label: string;
  value: number;
  /** The value as text (e.g. `$216`), printed beside the label in the legend and read out in the bar's label. */
  amount?: string;
  /** A CSS colour, normally a theme token such as `var(--c-ok)`. */
  color: string;
}

export interface HeroOptions {
  caption: string;
  /** The one hero number. */
  value: string;
  sub?: string;
  tone?: 'ok' | 'bad';
  /** Drawn beside the value, e.g. a "waiting for fuel" chip (src/ui/waitChip.ts). */
  badge?: HTMLElement | null;
  bar?: { segments: readonly HeroBarSegment[]; legend?: boolean };
  /** At most 3 secondary figures. */
  figures?: readonly { label: string; value: string }[];
}

/** The hero card: one big number per screen, a sub line, an optional stacked bar with a legend, and up to 3 figures. */
export function hero(o: HeroOptions): HTMLElement {
  const parts: (Node | null)[] = [
    h('div', { class: 'ns-hero-cap' }, o.caption),
    o.badge
      ? h('div', { class: 'ns-hero-row' }, h('div', { class: 'ns-hero-value', 'data-tone': o.tone }, o.value), o.badge)
      : h('div', { class: 'ns-hero-value', 'data-tone': o.tone }, o.value),
    o.sub ? h('div', { class: 'ns-hero-sub' }, o.sub) : null,
  ];
  if (o.bar) {
    const shares = barShares(o.bar.segments.map((s) => s.value));
    parts.push(h('div', { class: 'ns-bar-stack', role: 'img', 'aria-label': o.bar.segments.map((s) => `${s.label} ${s.amount ?? Math.round(s.value)}`).join(', ') },
      ...o.bar.segments.map((s, i) => (shares[i]! > 0 ? h('span', { style: { width: `${shares[i]}%`, background: s.color } }) : null))));
    if (o.bar.legend) {
      parts.push(h('ul', { class: 'ns-legend' }, ...o.bar.segments.map((s) =>
        h('li', {}, h('span', { class: 'ns-dot', style: { background: s.color }, 'aria-hidden': 'true' }), s.label,
          s.amount ? h('span', { class: 'ns-legend-amt' }, s.amount) : null))));
    }
  }
  if (o.figures?.length) {
    parts.push(h('div', { class: 'ns-figs' }, ...o.figures.slice(0, 3).map((f) =>
      h('div', { class: 'ns-fig' }, h('span', { class: 'ns-fig-l' }, f.label), h('span', { class: 'ns-fig-v' }, f.value)))));
  }
  return h('section', { class: 'ns-hero' }, ...parts);
}
