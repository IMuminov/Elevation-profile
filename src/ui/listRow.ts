import { h } from './dom';
import { icon, type IconName } from './icons';

export interface RowOptions {
  title: string;
  subtitle?: string;
  /** Right-hand value (at most two lines: the value and `valueSub`). */
  value?: string;
  valueSub?: string;
  icon?: IconName;
  /** Draws the icon white on a small coloured square (the Settings list). */
  tint?: 'indigo' | 'green' | 'blue' | 'ink' | 'orange' | 'sky' | 'grey' | 'red';
  /** Colours the value: ok (green), bad (red), muted. Never the only signal: the text carries the sign or the word. */
  tone?: 'ok' | 'bad' | 'muted';
  /** Colours only the second line (e.g. the net under a gross), when it differs from `tone`. */
  subTone?: 'ok' | 'bad' | 'muted';
  /** Makes the whole row a button with a chevron. */
  onClick?(e: MouseEvent): void;
  /** Makes the row a switch. */
  toggle?: { checked: boolean; onChange(checked: boolean): void };
}

/**
 * A list row: title, one subtitle line, a right-hand value of at most two lines, and a chevron when it opens something.
 * At least 56 px tall; the whole row is the button. A plain row (no onClick, no toggle) is a div.
 */
export function row(o: RowOptions): HTMLElement {
  const text = h('span', { class: 'ns-row-text' }, h('span', { class: 'ns-row-title' }, o.title), o.subtitle ? h('span', { class: 'ns-row-sub' }, o.subtitle) : null);
  const value = o.value !== undefined
    ? h('span', { class: 'ns-row-value', 'data-tone': o.tone, 'data-subtone': o.subTone }, h('span', { class: 'ns-row-v1' }, o.value), o.valueSub ? h('span', { class: 'ns-row-v2' }, o.valueSub) : null)
    : null;
  const lead = o.icon ? h('span', { class: 'ns-row-icon', 'data-tint': o.tint }, icon(o.icon, o.tint ? 18 : 20)) : null;
  if (o.toggle) {
    const t = o.toggle;
    const sw = h('span', { class: 'ns-switch', 'aria-hidden': 'true' }, h('span', { class: 'ns-switch-knob' }));
    const b = h('button', { type: 'button', class: 'ns-row ns-row-btn', role: 'switch', 'aria-checked': String(t.checked) }, lead, text, value, sw);
    b.addEventListener('click', () => {
      const next = b.getAttribute('aria-checked') !== 'true';
      b.setAttribute('aria-checked', String(next));
      t.onChange(next);
    });
    return b;
  }
  if (o.onClick) {
    const b = h('button', { type: 'button', class: 'ns-row ns-row-btn' }, lead, text, value, h('span', { class: 'ns-row-chev' }, icon('chevronRight', 18)));
    b.addEventListener('click', o.onClick);
    return b;
  }
  return h('div', { class: 'ns-row' }, lead, text, value);
}

/** A rounded group of rows with an optional heading (list header) and one muted note line under it. */
export function rowGroup(rows: readonly HTMLElement[], opts: { heading?: string; note?: string } = {}): HTMLElement {
  return h('section', { class: 'ns-group' },
    opts.heading ? h('h2', { class: 'ns-group-title' }, opts.heading) : null,
    h('div', { class: 'ns-list' }, ...rows),
    opts.note ? h('p', { class: 'ns-note' }, opts.note) : null);
}
