import { currentDieselPrice } from '../../fuel/currentPrice';
import { h } from '../../ui/dom';
import { TRUCK_OPT } from '../config';
import { compareScenarios } from '../simulation/financials';
import type { Scenario } from '../simulation/speedOptimizer';
import type { SettingsStore } from '../state/truckSettings';
import type { ForecastState } from './forecast';
import { DASH, fmtGal, fmtMoneyDelta, fmtMpg, fmtTimeDelta, fmtUsd } from './format';
import { fuelOnlySentence } from './viewModel';

export interface SpeedPanel {
  el: HTMLElement;
  update(f: ForecastState): void;
}

const dollarsPerHour = (x: number): string => `${fmtUsd(x)} per extra hour`;

/** One cruising-speed slider, its three result figures, one plain-language sentence and expandable details. */
export function createSpeedPanel(settings: SettingsStore): SpeedPanel {
  const s0 = settings.get();
  const slider = h('input', {
    id: 'tk-speed', type: 'range', class: 'tk-slider', min: s0.minSpeedMph, max: s0.maxSpeedMph, step: TRUCK_OPT.stepMph,
    value: s0.selectedMph, 'aria-describedby': 'tk-sentence',
  });
  const speedText = h('output', { class: 'tk-speed-value', for: 'tk-speed' });
  const refText = h('span', { class: 'tk-ref' });
  const mpg = h('span', { class: 'tk-fig', 'data-result': 'mpg' });
  const money = h('span', { class: 'tk-fig', 'data-result': 'money' });
  const time = h('span', { class: 'tk-fig', 'data-result': 'time' });
  const sentence = h('p', { id: 'tk-sentence', class: 'tk-sentence', 'aria-live': 'polite', 'data-sentence': '' });
  const hypo = h('p', { class: 'tk-hint', hidden: true });
  const perHour = h('dd');
  const galSaved = h('dd');
  const avg = h('dd');
  const results = h(
    'div', { class: 'tk-results' },
    h('div', null, h('span', { class: 'tk-fig-label' }, 'Trip MPG'), mpg),
    h('div', null, h('span', { class: 'tk-fig-label' }, 'Fuel cost'), money),
    h('div', null, h('span', { class: 'tk-fig-label' }, 'Moving time'), time),
  );
  const details = h(
    'details', { class: 'tk-details' },
    h('summary', null, 'More about this speed'),
    h('dl', { class: 'tk-dl' },
      h('dt', null, 'Savings per extra hour'), perHour,
      h('dt', null, 'Fuel saved'), galSaved,
      h('dt', null, 'Achieved average speed'), avg),
  );
  const el = h(
    'section', { class: 'tk-section tk-speed', 'aria-label': 'Cruising speed' },
    h('label', { class: 'tk-speed-label', for: 'tk-speed' }, 'Cruising speed target'),
    h('div', { class: 'tk-speed-row' }, speedText, refText),
    slider, results, sentence, hypo, details,
  );

  slider.addEventListener('input', () => settings.set({ selectedMph: Number(slider.value) }));

  const setFig = (node: HTMLElement, text: string, tone: string): void => {
    node.textContent = text;
    node.dataset.tone = tone;
  };

  return {
    el,
    update(f) {
      const s = settings.get();
      if (Number(slider.min) !== s.minSpeedMph) slider.min = String(s.minSpeedMph);
      if (Number(slider.max) !== s.maxSpeedMph) slider.max = String(s.maxSpeedMph);
      if (document.activeElement !== slider) slider.value = String(s.selectedMph);
      speedText.textContent = `${s.selectedMph} mph`;
      refText.textContent = `Normal: ${s.cruiseMph} mph`;
      const ref = f.reference;
      const sel = f.selected;
      slider.disabled = f.status === 'noRoute' || f.status === 'noProfile';
      el.classList.toggle('pending', f.selectedPending || f.status === 'computing');
      hypo.hidden = !sel?.hypothetical;
      hypo.textContent = 'Hypothetical target: no speed-limit data for this route, so this is not a driving recommendation.';
      if (ref && sel && (!ref.complete || !sel.complete)) {
        for (const n of [mpg, money, time]) setFig(n, DASH, 'neutral');
        sentence.textContent = `The forecast could not finish this route at ${(ref.complete ? sel : ref).speedMph} mph (${(ref.complete ? sel : ref).sim.reason ?? 'the truck cannot hold that speed'}), so no comparison is shown.`;
        perHour.textContent = galSaved.textContent = avg.textContent = DASH;
        return;
      }
      if (!ref || !sel) {
        const msg = f.status === 'noRoute' ? 'Plan a route to compare cruising speeds.'
          : f.status === 'error' ? (f.message ?? 'The forecast could not be calculated.')
          : f.status === 'noProfile' ? 'Waiting for the route elevation profile…'
          : 'Calculating the exact result for this speed…';
        for (const n of [mpg, money, time]) setFig(n, DASH, 'neutral');
        sentence.textContent = msg;
        perHour.textContent = galSaved.textContent = avg.textContent = DASH;
        return;
      }
      render(ref, sel, currentDieselPrice()?.pricePerGal ?? null);
    },
  };

  function render(ref: Scenario, sel: Scenario, price: number | null): void {
    setFig(mpg, fmtMpg(sel.mpg), 'neutral');
    const dtS = sel.timeS - ref.timeS;
    const t = fmtTimeDelta(dtS, TRUCK_OPT.nearZeroTimeS);
    setFig(time, sel.speedMph === ref.speedMph ? 'same as normal' : t.text, t.tone);
    const savedGal = ref.fuelGal - sel.fuelGal;
    if (price === null) {
      setFig(money, 'Log a fill-up', 'neutral');
      sentence.textContent = fuelOnlySentence(ref.speedMph, sel.speedMph, savedGal, dtS);
      perHour.textContent = 'Needs a fill-up price';
    } else {
      const c = compareScenarios(ref, sel, { dieselPricePerGal: price });
      const m = fmtMoneyDelta(c?.moneySaved ?? null);
      setFig(money, sel.speedMph === ref.speedMph ? 'same as normal' : m.text, m.tone);
      sentence.textContent = c?.sentence ?? DASH;
      perHour.textContent = c?.savingsPerExtraHour != null ? dollarsPerHour(c.savingsPerExtraHour) : 'Not meaningful (no extra driving time)';
    }
    galSaved.textContent = Math.abs(savedGal) < 0.05 ? '0 gal' : savedGal > 0 ? `${fmtGal(savedGal)} gal less` : `${fmtGal(-savedGal)} gal more`;
    avg.textContent = `${sel.achievedAvgMph.toFixed(1)} mph (target ${sel.targetMph} mph)`;
  }
}
