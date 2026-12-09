import { h } from '../../ui/dom';
import type { Metric, Quality } from './viewModel';

export interface MetricsView {
  el: HTMLElement;
  update(metrics: Metric[], quality: Quality): void;
}

const QUALITY_MARK: Record<Quality['level'], string> = { good: '●', limited: '▲', poor: '■', none: '○' };

/** The six primary metrics, a small "Estimated" label and one operating/quality indicator. */
export function createMetricsView(): MetricsView {
  const tiles = new Map<string, { root: HTMLElement; value: HTMLElement; unit: HTMLElement; note: HTMLElement }>();
  const grid = h('div', { class: 'tk-metrics' });
  const quality = h('p', { class: 'tk-quality', role: 'status' });
  const el = h('section', { class: 'tk-section', 'aria-label': 'Fuel estimates' }, grid, quality);

  const tile = (m: Metric) => {
    const value = h('span', { class: 'tk-value', 'data-metric': m.id });
    const unit = h('span', { class: 'tk-unit' });
    const note = h('span', { class: 'tk-note' });
    const root = h(
      'div',
      { class: 'tk-metric', role: 'group', 'aria-label': m.label },
      h('span', { class: 'tk-label' }, m.label),
      h('span', { class: 'tk-figure' }, value, unit),
      note,
    );
    grid.append(root);
    const t = { root, value, unit, note };
    tiles.set(m.id, t);
    return t;
  };

  return {
    el,
    update(metrics, q) {
      for (const m of metrics) {
        const t = tiles.get(m.id) ?? tile(m);
        t.value.textContent = m.value;
        t.unit.textContent = m.empty ? '' : m.unit;
        t.note.textContent = m.note;
        t.root.classList.toggle('empty', m.empty);
        t.root.classList.toggle('prominent', m.id === 'currentMpg' || m.id === 'tripMpg');
      }
      quality.className = `tk-quality ${q.level}`;
      quality.replaceChildren(h('span', { 'aria-hidden': 'true' }, QUALITY_MARK[q.level]), ` ${q.text}`);
    },
  };
}
