import { h } from '../../ui/dom';
import type { Metric, Quality } from './viewModel';

type MetricId = Metric['id'];

export interface MetricsView {
  /** The quality line ("Estimate, good elevation data"). */
  el: HTMLElement;
  /** One tile per metric; Today's Fuel now screen places them into its cards. */
  tile(id: MetricId): HTMLElement;
  update(metrics: Metric[], quality: Quality): void;
}

const QUALITY_MARK: Record<Quality['level'], string> = { good: '●', limited: '▲', poor: '■', none: '○' };
const LABELS: Record<MetricId, string> = {
  currentMpg: 'Current MPG', tripMpg: 'Trip MPG', totalFuel: 'Trip fuel', currentSpeed: 'Current speed',
  tripCost: 'Trip fuel cost', terrainImpact: 'Terrain impact',
};

/** The six primary metrics as separate tiles, and one operating/quality line. */
export function createMetricsView(): MetricsView {
  const tiles = new Map<MetricId, { root: HTMLElement; value: HTMLElement; unit: HTMLElement; note: HTMLElement }>();
  for (const id of Object.keys(LABELS) as MetricId[]) {
    const value = h('span', { class: 'tk-value', 'data-metric': id });
    const unit = h('span', { class: 'tk-unit' });
    const note = h('span', { class: 'tk-note' });
    const root = h('div', { class: 'tk-metric', role: 'group', 'aria-label': LABELS[id] },
      h('span', { class: 'tk-label' }, LABELS[id]), h('span', { class: 'tk-figure' }, value, unit), note);
    tiles.set(id, { root, value, unit, note });
  }
  const quality = h('p', { class: 'tk-quality', role: 'status' });

  return {
    el: quality,
    tile: (id) => tiles.get(id)!.root,
    update(metrics, q) {
      for (const m of metrics) {
        const t = tiles.get(m.id)!;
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
