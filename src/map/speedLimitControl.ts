// The speed limit sign as a MapLibre control: top-right, under the map's buttons (added after them).
import type { IControl } from 'maplibre-gl';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { createSpeedLimitSign } from '../ui/speedLimitSign';

export class SpeedLimitControl implements IControl {
  private el: HTMLElement | null = null;
  constructor(private readonly store: Store) {}
  onAdd(): HTMLElement {
    this.el = h('div', { class: 'maplibregl-ctrl sl-ctrl' }, createSpeedLimitSign(this.store, 'map'));
    return this.el;
  }
  onRemove(): void { this.el?.remove(); this.el = null; }
}
