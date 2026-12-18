// Today → Fuel now → Speed vs fuel, in the Fuel now look (design A "Gauge", owner 2026-12-18), most important first:
// the cruising speed big with the answer in a pill ("$23 saved"), the slider with − / + (big targets for gloves) and a mark
// at the normal speed, one plain sentence; the route's fuel at that speed in Today's dark card; the trade-off (money,
// time, dollars per extra hour) in one white card; the fine print. Styles: src/styles/speed.css.
import { currentDieselPrice } from '../../fuel/currentPrice';
import '../../styles/speed.css';
import { h } from '../../ui/dom';
import { TRUCK_OPT } from '../config';
import { compareScenarios } from '../simulation/financials';
import type { Scenario } from '../simulation/speedOptimizer';
import type { SettingsStore } from '../state/truckSettings';
import type { ForecastState } from './forecast';
import { DASH, fmtGal, fmtMoneyDelta, fmtMpg, fmtTimeDelta } from './format';
import { fuelOnlySentence } from './viewModel';

export interface SpeedPanel {
  el: HTMLElement;
  update(f: ForecastState): void;
}

const usd0 = (x: number): string => `$${Math.round(x).toLocaleString('en-US')}`;
/** "$31 saved" / "$12 extra" (whole dollars: the cents are noise at this scale). */
const moneyDelta = (saved: number | null | undefined): { text: string; tone: string } => {
  const d = fmtMoneyDelta(saved);
  if (saved == null || d.tone === 'neutral') return d;
  return { text: saved > 0 ? `${usd0(saved)} saved` : `${usd0(-saved)} extra`, tone: d.tone };
};
/** "+49 min" / "−12 min" (or "+1 h 05 min"), and its tone: more driving is bad. */
const timeDelta = (dtS: number): { text: string; tone: string } => {
  const t = fmtTimeDelta(dtS, TRUCK_OPT.nearZeroTimeS);
  if (t.tone === 'neutral') return { text: 'about the same', tone: 'neutral' };
  const m = Math.round(Math.abs(dtS) / 60);
  const body = m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
  return { text: `${dtS > 0 ? '+' : '−'}${body}`, tone: t.tone };
};

/** One cruising-speed slider, the answer, the route's fuel at that speed and the trade-off. */
export function createSpeedPanel(settings: SettingsStore): SpeedPanel {
  const s0 = settings.get();
  const slider = h('input', {
    id: 'tk-speed', type: 'range', class: 'tk-slider sv-slider', min: s0.minSpeedMph, max: s0.maxSpeedMph, step: TRUCK_OPT.stepMph,
    value: s0.selectedMph, 'aria-describedby': 'tk-sentence',
  });
  const setMph = (mph: number): void => {
    const s = settings.get();
    settings.set({ selectedMph: Math.min(s.maxSpeedMph, Math.max(s.minSpeedMph, mph)) });
  };
  const step = (d: number) => (): void => setMph(settings.get().selectedMph + d * TRUCK_OPT.stepMph);
  const minus = h('button', { type: 'button', class: 'sv-step', 'aria-label': 'Slower', onclick: step(-1) }, h('span', { 'aria-hidden': 'true' }, '−'));
  const plus = h('button', { type: 'button', class: 'sv-step', 'aria-label': 'Faster', onclick: step(1) }, h('span', { 'aria-hidden': 'true' }, '+'));
  const normalBtn = h('button', { type: 'button', class: 'sv-normal tk-ref', onclick: () => setMph(settings.get().cruiseMph) });

  const speedN = h('span', { class: 'sv-big-n' });
  const speedText = h('output', { class: 'tk-speed-value sv-big', for: 'tk-speed' }, speedN, h('span', { class: 'sv-big-u' }, ' mph'));
  const money = h('span', { class: 'tk-fig sv-pill', 'data-result': 'money' });
  const mark = h('span', { class: 'sv-mark', 'aria-hidden': 'true' });
  const minL = h('span');
  const maxL = h('span');
  const sentence = h('p', { id: 'tk-sentence', class: 'tk-sentence sv-sentence', 'aria-live': 'polite', 'data-sentence': '' });

  // the route's fuel at this speed: Today's dark card
  const atCap = h('span', { class: 'sv-at-cap' });
  const cost = h('span', { class: 'sv-cost' });
  const gal = h('span');
  const mpg = h('span', { class: 'tk-fig', 'data-result': 'mpg' });
  const vs = h('p', { class: 'sv-vs' });
  const card = h('section', { class: 'sv-card', 'aria-label': 'Fuel at this speed' },
    atCap, cost, h('p', { class: 'sv-meta' }, gal, ' · ', mpg, ' mpg'), vs);

  // the trade-off
  const saved = h('span', { class: 'sv-sub' });
  const time = h('span', { class: 'tk-fig', 'data-result': 'time' });
  const avg = h('span', { class: 'sv-sub' });
  const perHour = h('p', { class: 'sv-perhour' });
  const trade = h('section', { class: 'sv-trade', 'aria-label': 'The trade-off' },
    h('div', { class: 'sv-trade-grid' },
      h('div', {}, h('span', { class: 'sv-cap' }, 'Fuel'), h('span', { class: 'sv-trade-v', 'data-copy': 'money' }), saved),
      h('div', {}, h('span', { class: 'sv-cap' }, 'Time'), time, avg)),
    perHour);
  const moneyCopy = trade.querySelector<HTMLElement>('[data-copy="money"]')!;
  const hypo = h('p', { class: 'tk-hint sv-hypo', hidden: true },
    'Hypothetical target: no speed-limit data for this route, so this is not a driving recommendation.');

  const el = h('section', { class: 'tk-section tk-speed sv', 'aria-label': 'Cruising speed' },
    h('div', { class: 'sv-hero' },
      h('div', { class: 'sv-head' }, h('label', { class: 'tk-speed-label sv-label', for: 'tk-speed' }, 'Cruising speed'), normalBtn),
      h('div', { class: 'sv-big-row' }, speedText, money),
      h('div', { class: 'sv-slide' }, minus, h('div', { class: 'sv-track' }, slider, mark), plus),
      h('div', { class: 'sv-ends', 'aria-hidden': 'true' }, minL, maxL),
      sentence),
    card, trade, hypo);

  slider.addEventListener('input', () => settings.set({ selectedMph: Number(slider.value) }));

  const setFig = (node: HTMLElement, text: string, tone: string): void => {
    if (node.textContent !== text) node.textContent = text;
    node.dataset.tone = tone;
  };
  const blank = (msg: string): void => {
    setFig(money, DASH, 'neutral');
    setFig(moneyCopy, DASH, 'neutral');
    setFig(time, DASH, 'neutral');
    setFig(mpg, DASH, 'neutral');
    cost.textContent = DASH;
    gal.textContent = `${DASH} gal`;
    vs.textContent = saved.textContent = avg.textContent = perHour.textContent = '';
    sentence.textContent = msg;
  };

  return {
    el,
    update(f) {
      const s = settings.get();
      if (Number(slider.min) !== s.minSpeedMph) slider.min = String(s.minSpeedMph);
      if (Number(slider.max) !== s.maxSpeedMph) slider.max = String(s.maxSpeedMph);
      if (document.activeElement !== slider) slider.value = String(s.selectedMph);
      const span = Math.max(1, s.maxSpeedMph - s.minSpeedMph);
      // the thumb's centre runs from 14 px to the width less 14 px: the fill and the normal mark follow it (speed.css)
      el.style.setProperty('--sv-k', String((s.selectedMph - s.minSpeedMph) / span));
      el.style.setProperty('--sv-mark', String((s.cruiseMph - s.minSpeedMph) / span));
      minL.textContent = `${s.minSpeedMph}`;
      maxL.textContent = `${s.maxSpeedMph} mph`;
      speedN.textContent = String(s.selectedMph);
      normalBtn.textContent = s.selectedMph === s.cruiseMph ? `Normal: ${s.cruiseMph} mph` : `Back to ${s.cruiseMph} mph`;
      normalBtn.disabled = s.selectedMph === s.cruiseMph;
      atCap.textContent = `At ${s.selectedMph} mph`;
      const off = f.status === 'noRoute' || f.status === 'noProfile';
      slider.disabled = minus.disabled = plus.disabled = off;
      el.classList.toggle('pending', f.selectedPending || f.status === 'computing');
      const ref = f.reference;
      const sel = f.selected;
      hypo.hidden = !sel?.hypothetical;
      if (ref && sel && (!ref.complete || !sel.complete)) {
        const bad = ref.complete ? sel : ref;
        blank(`The forecast could not finish this route at ${bad.speedMph} mph (${bad.sim.reason ?? 'the truck cannot hold that speed'}), so no comparison is shown.`);
        return;
      }
      if (!ref || !sel) {
        blank(f.status === 'noRoute' ? 'Plan a route to compare cruising speeds.'
          : f.status === 'error' ? (f.message ?? 'The forecast could not be calculated.')
          : f.status === 'noProfile' ? 'Waiting for the route elevation profile…'
          : 'Calculating the exact result for this speed…');
        return;
      }
      render(ref, sel, currentDieselPrice()?.pricePerGal ?? null);
    },
  };

  function render(ref: Scenario, sel: Scenario, price: number | null): void {
    const same = sel.speedMph === ref.speedMph;
    setFig(mpg, fmtMpg(sel.mpg), 'neutral');
    gal.textContent = `${fmtGal(sel.fuelGal)} gal`;
    const dtS = sel.timeS - ref.timeS;
    const t = timeDelta(dtS);
    setFig(time, same ? 'same as normal' : t.text, same ? 'neutral' : t.tone);
    avg.textContent = `${same || t.tone === 'neutral' ? '' : dtS > 0 ? 'more driving · ' : 'less driving · '}average ${sel.achievedAvgMph.toFixed(1)} mph`;
    const savedGal = ref.fuelGal - sel.fuelGal;
    saved.textContent = Math.abs(savedGal) < 0.05 ? '0 gal' : savedGal > 0 ? `${fmtGal(savedGal)} gal less` : `${fmtGal(-savedGal)} gal more`;
    if (price === null) {
      cost.textContent = `${fmtGal(sel.fuelGal)} gal`;
      vs.textContent = same ? 'Your normal speed' : `vs ${fmtGal(ref.fuelGal)} gal at ${ref.speedMph} mph`;
      setFig(money, same ? 'Normal' : 'Log a fill-up for $', 'neutral');
      setFig(moneyCopy, saved.textContent, savedGal > 0.05 ? 'good' : savedGal < -0.05 ? 'bad' : 'neutral');
      saved.textContent = 'Log a fill-up to see dollars';
      sentence.textContent = fuelOnlySentence(ref.speedMph, sel.speedMph, savedGal, dtS);
      perHour.textContent = '';
      return;
    }
    cost.textContent = usd0(sel.fuelGal * price);
    vs.textContent = same ? 'Your normal speed' : `vs ${usd0(ref.fuelGal * price)} · ${fmtGal(ref.fuelGal)} gal at ${ref.speedMph} mph`;
    const c = compareScenarios(ref, sel, { dieselPricePerGal: price });
    const m = moneyDelta(c?.moneySaved ?? null);
    setFig(money, same ? 'Normal' : m.text, same ? 'neutral' : m.tone);
    setFig(moneyCopy, same ? 'same as normal' : m.text, same ? 'neutral' : m.tone);
    sentence.textContent = c?.sentence ?? DASH;
    perHour.textContent = same ? '' : c?.savingsPerExtraHour != null && c.savingsPerExtraHour > 0
      ? `Worth ${usd0(c.savingsPerExtraHour)} for each extra hour on the road`
      : dtS < -TRUCK_OPT.nearZeroTimeS ? 'Faster, and it costs more fuel' : '';
  }
}
