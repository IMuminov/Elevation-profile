// The grade sign as a MapLibre control: top-right, under the map's buttons (added after them).
import type { IControl } from 'maplibre-gl';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { createGradeSign } from '../ui/gradeSign';

export class GradeSignControl implements IControl {
  private el: HTMLElement | null = null;
  constructor(private readonly store: Store) {}
  onAdd(): HTMLElement {
    this.el = h('div', { class: 'maplibregl-ctrl gs-ctrl' }, createGradeSign(this.store));
    return this.el;
  }
  onRemove(): void { this.el?.remove(); this.el = null; }
}
