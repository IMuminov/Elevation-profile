import type { Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { throttle } from '../util/debounce';
import { formatElevation } from '../util/units';
import { RAMP_MAX, RAMP_MIN, rampToCssGradient } from './colorRamp';

const COLLAPSE_KEY = 'ep:legend:collapsed';
const TICKS_M = [0, 1000, 2000, 3000, 4000];

export function mountLegend(
  map: MlMap,
  store: Store,
  parent: HTMLElement,
): { setCursorElevation(m: number | null): void } {
  let collapsed = false;
  try {
    collapsed = localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    /* ignore */
  }

  const bar = h('div', { class: 'legend-bar', style: { background: rampToCssGradient('to top') } });
  const labels = h('div', { class: 'legend-labels' });
  const readout = h('div', { class: 'legend-cursor', 'aria-live': 'off' }, 'Cursor: —');
  const body = h('div', { class: 'legend-body' }, h('div', { class: 'legend-scale' }, bar, labels), readout);
  const toggle = h(
    'button',
    { type: 'button', class: 'legend-toggle', 'aria-expanded': String(!collapsed) },
    'Elevation',
  );
  const root = h('div', { class: 'legend' }, toggle, body);
  body.hidden = collapsed;
  toggle.addEventListener('click', () => {
    body.hidden = !body.hidden;
    toggle.setAttribute('aria-expanded', String(!body.hidden));
    try {
      localStorage.setItem(COLLAPSE_KEY, body.hidden ? '1' : '0');
    } catch {
      /* ignore */
    }
  });
  parent.append(root);

  const renderLabels = () => {
    labels.replaceChildren();
    for (const m of TICKS_M) {
      const pct = ((m - RAMP_MIN) / (RAMP_MAX - RAMP_MIN)) * 100;
      labels.append(h('span', { style: { bottom: `${pct}%` } }, formatElevation(m, store.get().units)));
    }
  };
  renderLabels();
  store.subscribe(['units'], renderLabels);

  let lastM: number | null = null;
  const setCursorElevation = (m: number | null) => {
    lastM = m;
    readout.textContent = `Cursor: ${m === null ? '—' : formatElevation(m, store.get().units)}`;
  };
  store.subscribe(['units'], () => setCursorElevation(lastM));

  const probe = (lng: number, lat: number) => {
    const t = store.get().terrain;
    if (!t.enabled3d) return setCursorElevation(null);
    const raw = map.queryTerrainElevation([lng, lat]);
    // MapLibre's queryTerrainElevation returns the exaggerated height (verified in DECISIONS.md).
    setCursorElevation(raw === null || raw === undefined ? null : raw / t.exaggeration);
  };
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (isTouch) map.on('click', (e) => probe(e.lngLat.lng, e.lngLat.lat));
  else
    map.on(
      'mousemove',
      throttle((e: { lngLat: { lng: number; lat: number } }) => probe(e.lngLat.lng, e.lngLat.lat), 50),
    );

  return { setCursorElevation };
}
