// The grade sign as a MapLibre control: top-right, under the map's buttons (added after them). When the graph is on
// screen too (iPad, side by side) only the graph's sign shows.
import type { IControl } from 'maplibre-gl';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { createGradeSign, graphSignOnScreen } from '../ui/gradeSign';

export class GradeSignControl implements IControl {
  private el: HTMLElement | null = null;
  constructor(private readonly store: Store) {}
  onAdd(): HTMLElement {
    this.el = h('div', { class: 'maplibregl-ctrl gs-ctrl' }, createGradeSign(this.store, 'map', { yieldTo: graphSignOnScreen }));
    return this.el;
  }
  onRemove(): void { this.el?.remove(); this.el = null; }
}
