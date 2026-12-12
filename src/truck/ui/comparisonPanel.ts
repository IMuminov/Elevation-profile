import { currentDieselPrice } from '../../fuel/currentPrice';
import { h } from '../../ui/dom';
import { cssVar } from '../../util/theme';
import { bestScenario, fuelCost, type OptimizeMode } from '../simulation/financials';
import type { Scenario } from '../simulation/speedOptimizer';
import { validateField, type SettingsStore } from '../state/truckSettings';
import type { ForecastState } from './forecast';
import { DASH, fmtGal, fmtHm, fmtMpg, fmtUsd } from './format';

type ChartMetric = 'mpg' | 'cost' | 'time';
const METRICS: Array<{ id: ChartMetric; label: string }> = [
  { id: 'mpg', label: 'MPG' }, { id: 'cost', label: 'Fuel cost' }, { id: 'time', label: 'Moving time' },
];
const MODES: Array<{ id: OptimizeMode; label: string }> = [
  { id: 'fuel', label: 'Least fuel' }, { id: 'balanced', label: 'Balanced (fuel + time value)' }, { id: 'time', label: 'Shortest moving time' },
];

export interface ComparisonPanel {
  el: HTMLDetailsElement;
  update(f: ForecastState): void;
}

/** Collapsed by default. The chart library is loaded only when the section is first opened. */
export function createComparisonPanel(settings: SettingsStore): ComparisonPanel {
  let metric: ChartMetric = 'mpg';
  let mode: OptimizeMode = 'fuel';
  let last: ForecastState | null = null;
  let chart: import('uplot') | null = null;
  let chartLoading = false;
  let ro: ResizeObserver | null = null;

  const tbody = h('tbody');
  const best = h('p', { class: 'tk-best', 'aria-live': 'polite' });
  const chartBox = h('div', { class: 'tk-chart', role: 'img', 'aria-label': 'Chart of the selected metric by cruising speed' });
  const metricBtns = METRICS.map((m) => {
    const b = h('button', { type: 'button', class: 'tk-chip', 'aria-pressed': String(m.id === metric), 'data-metric': m.id }, m.label);
    b.addEventListener('click', () => { metric = m.id; for (const x of metricBtns) x.setAttribute('aria-pressed', String(x.dataset.metric === metric)); draw(); });
    return b;
  });
  const modeSel = h('select', { id: 'tk-mode', class: 'tk-select' }, MODES.map((m) => h('option', { value: m.id }, m.label)));
  modeSel.addEventListener('change', () => { mode = modeSel.value as OptimizeMode; render(); });
  const timeInput = h('input', { id: 'tk-time-value', type: 'text', inputmode: 'decimal', class: 'tk-input', placeholder: 'Optional', 'aria-describedby': 'tk-time-msg' });
  const timeMsg = h('span', { id: 'tk-time-msg', class: 'tk-field-msg', role: 'alert' });
  timeInput.addEventListener('change', () => {
    const r = validateField('hourlyTimeValue', timeInput.value);
    timeMsg.textContent = r.ok ? '' : r.error;
    if (r.ok) settings.set({ hourlyTimeValue: r.value });
  });

  const el = h(
    'details', { class: 'tk-details tk-compare' },
    h('summary', null, 'Compare all speeds'),
    h('div', { class: 'tk-toolbar', role: 'group', 'aria-label': 'Chart metric' }, metricBtns),
    chartBox,
    h('div', { class: 'tk-table-wrap' },
      h('table', { class: 'tk-table' },
        h('caption', { class: 'sr-only' }, 'Modelled results by target cruising speed'),
        h('thead', null, h('tr', null, ['Target speed', 'Trip MPG', 'Gallons', 'Cost', 'Moving time'].map((t) => h('th', { scope: 'col' }, t)))),
        tbody)),
    h('div', { class: 'tk-field' }, h('label', { for: 'tk-mode' }, 'Best speed by'), modeSel),
    h('div', { class: 'tk-field' }, h('label', { for: 'tk-time-value' }, 'Value of an hour of driving ($/h)'), timeInput, timeMsg),
    best,
  );
  el.addEventListener('toggle', () => { if (el.open) { render(); void ensureChart(); } });

  const values = (s: Scenario, price: number | null): number | null =>
    metric === 'mpg' ? s.mpg : metric === 'time' ? s.timeS / 3600 : price === null ? null : fuelCost(s, { dieselPricePerGal: price });

  function render(): void {
    const f = last;
    const set = settings.get();
    if (document.activeElement !== timeInput) timeInput.value = set.hourlyTimeValue === null ? '' : String(set.hourlyTimeValue);
    modeSel.value = mode;
    if (!f || f.scenarios.length === 0) {
      tbody.replaceChildren(h('tr', null, h('td', { colspan: 5 }, 'No forecast yet. Plan a route first.')));
      best.textContent = '';
      return;
    }
    const price = currentDieselPrice()?.pricePerGal ?? null;
    tbody.replaceChildren(...f.scenarios.map((s) => {
      const tags = [s.speedMph === f.reference?.speedMph ? 'normal' : '', s.speedMph === f.selected?.speedMph ? 'selected' : ''].filter(Boolean);
      return h(
        'tr', { class: tags.join(' '), 'aria-current': s.speedMph === f.selected?.speedMph ? 'true' : null },
        h('th', { scope: 'row' }, `${s.speedMph} mph`, tags.length ? h('span', { class: 'tk-tag' }, ` (${tags.join(', ')})`) : null),
        s.complete
          ? [h('td', null, fmtMpg(s.mpg)), h('td', null, fmtGal(s.fuelGal)),
            h('td', null, price === null ? DASH : fmtUsd(s.fuelGal * price)), h('td', null, fmtHm(s.timeS))]
          : h('td', { colspan: 4 }, 'Forecast could not finish this route'),
      );
    }));
    const eligible = f.scenarios.filter((s) => s.complete);
    const needsPrice = mode !== 'time' && price === null;
    const winner = eligible.length >= 3 && !needsPrice ? bestScenario(eligible, mode, { dieselPricePerGal: price ?? 0, hourlyTimeValue: set.hourlyTimeValue ?? 0 }) : null;
    const hypo = winner?.hypothetical ? ' (hypothetical: no speed-limit data)' : '';
    best.textContent = winner
      ? `Best by this measure among the modelled speeds: ${winner.speedMph} mph${hypo}. This is a modelled comparison, not a universal optimum.`
      : needsPrice ? 'Log a diesel fill-up in the bot to rank by cost.' : 'Not enough complete scenarios to name a best speed.';
    draw();
  }

  const axisStyle = () => ({
    stroke: () => cssVar('--c-fg'),
    grid: { stroke: () => cssVar('--c-chart-grid'), width: 1 },
    ticks: { stroke: () => cssVar('--c-chart-tick'), width: 1 },
  });

  async function ensureChart(): Promise<void> {
    if (chart || chartLoading) return;
    chartLoading = true;
    try {
      const [{ default: uPlot }] = await Promise.all([import('uplot'), import('uplot/dist/uPlot.min.css')]);
      const w = Math.max(260, chartBox.clientWidth || 320);
      chart = new uPlot({
        width: w, height: 200, legend: { show: false }, cursor: { show: false },
        scales: { x: { time: false } },
        axes: [{ label: 'Target speed (mph)', ...axisStyle() }, axisStyle()],
        series: [
          {},
          // scheme colours, read at every draw (the chart redraws on ep:theme): all speeds, the reference, the selected ring
          { stroke: () => cssVar('--viz-1'), width: 2, points: { show: true, size: 5 } },
          { stroke: () => cssVar('--viz-2'), width: 0, points: { show: true, size: 11, fill: () => cssVar('--viz-2') }, paths: () => null },
          { stroke: () => cssVar('--c-fg'), width: 0, points: { show: true, size: 13, fill: 'transparent', stroke: () => cssVar('--c-fg'), width: 2 }, paths: () => null },
        ],
      }, [[0], [null], [null], [null]], chartBox);
      ro = new ResizeObserver(() => chart?.setSize({ width: Math.max(260, chartBox.clientWidth), height: 200 }));
      ro.observe(chartBox);
      window.addEventListener('ep:theme', () => chart?.redraw(true, true));
      draw();
    } finally { chartLoading = false; }
  }

  function draw(): void {
    if (!chart || !last || last.scenarios.length === 0) return;
    const price = currentDieselPrice()?.pricePerGal ?? null;
    const sc = last.scenarios;
    const ys = sc.map((s) => values(s, price));
    const only = (target: number | undefined) => sc.map((s, i) => (s.speedMph === target ? ys[i] ?? null : null));
    chart.setData([sc.map((s) => s.speedMph), ys, only(last.reference?.speedMph), only(last.selected?.speedMph)]);
    chartBox.setAttribute('aria-label', `${METRICS.find((m) => m.id === metric)?.label ?? ''} by target cruising speed`);
  }

  return {
    el,
    update(f) { last = f; if (el.open) render(); },
  };
}
