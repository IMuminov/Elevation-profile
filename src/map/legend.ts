import type { Map as MlMap } from 'maplibre-gl';
import type { Store } from '../state/store';
import { h } from '../ui/dom';
import { sampleElevation } from '../elevation/sampler';
import { tileCache } from '../elevation/tileCache';
import { throttle } from '../util/debounce';
import { LEGEND_TICKS } from '../config';
import { icon } from '../ui/icons';
import { M_PER_FT, formatElevation } from '../util/units';
import { RAMP_MAX, RAMP_MIN, rampToCssGradient } from './colorRamp';
import { onMapLongPress } from './longPress';

const COLLAPSE_KEY = 'ep:legend:collapsed';
const nf = new Intl.NumberFormat('en-US');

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

  const gradient = rampToCssGradient('to right');
  const bar = h('div', { class: 'legend-bar', style: { background: gradient } });
  const labels = h('div', { class: 'legend-labels' });
  const readoutVal = h('strong', null, '—');
  const readout = h(
    'div',
    { class: 'legend-cursor', 'aria-live': 'off' },
    h('span', null, window.matchMedia?.('(pointer: coarse)').matches ? 'Hold map' : 'Cursor'),
    readoutVal,
  );
  const body = h('div', { class: 'legend-body' }, bar, labels, readout);
  const chevron = h('span', { class: 'legend-chev' });
  const unitEl = h('span', { class: 'legend-unit' });
  const toggle = h(
    'button',
    { type: 'button', class: 'legend-toggle', 'aria-expanded': String(!collapsed), title: 'Elevation legend' },
    h('span', { class: 'legend-swatch', style: { background: gradient }, 'aria-hidden': 'true' }),
    h('span', { class: 'legend-name' }, 'Elevation ', unitEl),
    chevron,
  );
  const root = h('div', { class: 'legend' }, toggle, body);
  const setOpen = (open: boolean) => {
    body.hidden = !open;
    root.classList.toggle('collapsed', !open);
    toggle.setAttribute('aria-expanded', String(open));
    chevron.replaceChildren(icon(open ? 'chevronDown' : 'chevronUp', 14));
  };
  setOpen(!collapsed);
  toggle.addEventListener('click', () => {
    setOpen(body.hidden === true);
    try {
      localStorage.setItem(COLLAPSE_KEY, body.hidden ? '1' : '0');
    } catch {
      /* ignore */
    }
  });
  parent.append(root);

  const renderLabels = () => {
    const units = store.get().units;
    const ticks = LEGEND_TICKS[units];
    labels.replaceChildren();
    ticks.forEach((v, i) => {
      const m = units === 'imperial' ? v * M_PER_FT : v;
      const pct = ((m - RAMP_MIN) / (RAMP_MAX - RAMP_MIN)) * 100;
      labels.append(h('span', { style: { left: `${pct}%` } }, i === 0 ? '0' : nf.format(v)));
    });
    unitEl.textContent = units === 'imperial' ? 'ft' : 'm';
  };
  renderLabels();
  store.subscribe(['units'], renderLabels);

  let lastM: number | null = null;
  const setCursorElevation = (m: number | null) => {
    lastM = m;
    readoutVal.textContent = m === null ? '—' : formatElevation(m, store.get().units);
  };
  store.subscribe(['units'], () => setCursorElevation(lastM));

  let ctl: AbortController | null = null;
  const probe = (lng: number, lat: number) => {
    ctl?.abort();
    ctl = new AbortController();
    const z = Math.max(8, Math.min(13, Math.round(map.getZoom())));
    readoutVal.textContent = '…';
    sampleElevation([lng, lat], z, tileCache, ctl.signal).then(
      (m) => setCursorElevation(Number.isNaN(m) ? null : m),
      (err: unknown) => {
        if (!(err instanceof DOMException && err.name === 'AbortError')) setCursorElevation(null);
      },
    );
  };
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  if (isTouch) onMapLongPress(map, (e) => probe(e.lngLat.lng, e.lngLat.lat));
  else
    map.on(
      'mousemove',
      throttle((e: { lngLat: { lng: number; lat: number } }) => probe(e.lngLat.lng, e.lngLat.lat), 50),
    );

  return { setCursorElevation };
}
