// Weeks → Week: the `‹ This week ›` stepper over the weeks (it was Money → Week's; the rest of that screen went with the
// Money page in Weeks Part 12).
import { weekLabel } from '../loads/weeks';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { WeekEntry } from './model';

/** `‹ This week ›`: moves between weeks, newest first (so "previous" is the older one). */
export function weekStepper(entries: readonly WeekEntry[], index: number, today: string, go: (i: number) => void): HTMLElement {
  const e = entries[index]!;
  const lab = weekLabel(e.key, today);
  const btn = (label: string, to: number, glyph: 'chevronLeft' | 'chevronRight') =>
    h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': label, disabled: to < 0 || to >= entries.length, onclick: () => go(to) }, icon(glyph, 22));
  return h('div', { class: 'ns-stepper' },
    btn('Older week', index + 1, 'chevronLeft'),
    h('div', { class: 'ns-stepper-label', role: 'status' }, h('strong', {}, lab.name), h('span', {}, lab.range)),
    btn('Newer week', index - 1, 'chevronRight'));
}
