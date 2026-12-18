// The Weather screen's big card, drawn from its model (src/weather/heroText.ts): a picture and the words for what matters
// most on the way. Rebuilt only when what it says changes, so its pictures keep moving smoothly between updates.
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import type { HeroModel } from '../weather/heroText';
import type { HeroKind } from '../weather/heroPick';
import { artAir, artFall, artFog, artIce, artSky, artWind, barChart, tempChart } from './weatherArt';

const ICON: Record<HeroKind, Parameters<typeof icon>[0]> = {
  ice: 'road', storm: 'alert', snow: 'snow', wind: 'wind', fog: 'fog', rain: 'rain', cold: 'thermometer', hot: 'thermometer', clear: 'sun',
};

const lines = (text: string): Array<string | HTMLElement> => text.split('\n').flatMap((t, i) => (i ? [h('br'), t] : [t]));

function picture(m: HeroModel): Element | null {
  switch (m.kind) {
    case 'clear': return artSky(m.night);
    case 'ice': return artIce();
    case 'fog': return artFog();
    case 'wind': return artWind(m.windRel, m.windWords ? `Seen from above: the wind ${m.windWords}` : 'Seen from above: your truck in the wind');
    case 'snow': case 'rain': case 'storm':
      return m.bars ? barChart(m.bars, null, m.ticks, m.kind === 'snow' ? 'Snow place by place on the way' : 'Rain place by place on the way') : null;
    case 'cold': case 'hot':
      return m.temps ? tempChart(m.temps, m.tempMark, m.ticks, `The temperature place by place on the way`) : null;
  }
}

function background(m: HeroModel): Element | null {
  if (m.kind === 'snow' || m.kind === 'rain' || m.kind === 'storm') return artFall(m.kind);
  if (m.kind === 'cold' || m.kind === 'hot') return artAir(m.kind);
  return null;
}

/** The card for this model. */
export function heroCard(m: HeroModel): HTMLElement {
  const big = m.big === null ? null : h('div', { class: 'wxh-bigbox' },
    h('span', { class: 'wxh-big' }, m.big, m.bigUnit ? h('small', null, ` ${m.bigUnit}`) : null),
    m.bigNote ? h('span', { class: 'wxh-note' }, ...lines(m.bigNote)) : null);
  const bg = background(m), pic = picture(m);
  const wind = m.kind === 'wind' && m.bars ? barChart(m.bars, m.barLine, m.ticks, 'Gusts place by place on the way') : null;
  return h('section', { class: 'wxh', dataset: { kind: m.kind, night: String(m.night) }, 'aria-label': 'The main thing on your drive', role: 'status' },
    bg ? h('div', { class: 'wxh-bg' }, bg) : null,
    h('div', { class: 'wxh-body' },
      h('p', { class: 'wxh-cap' }, icon(m.night && m.kind === 'clear' ? 'moon' : ICON[m.kind], 16), m.cap),
      h('div', { class: `wxh-top${m.title ? '' : ' wxh-top-big'}` }, m.title ? h('h2', { class: 'wxh-title' }, ...lines(m.title)) : null, big),
      m.windWords ? h('p', { class: 'wxh-side' }, `Wind ${m.windWords}`) : null,
      m.sub ? h('p', { class: 'wxh-sub' }, m.sub) : null,
      pic ? h('div', { class: 'wxh-pic' }, pic) : null,
      wind,
      m.stats.length ? h('div', { class: 'wxh-stats' }, ...m.stats.map(([v, l]) => h('div', null, h('span', { class: 'wxh-stat' }, v), h('span', { class: 'wxh-stat-label' }, l)))) : null,
      m.tip ? h('p', { class: 'wxh-tip' }, icon('alert', 16), m.tip) : null));
}

/** Keeps one big card in `host`, rebuilt only when its model changes. */
export function heroSlot(host: HTMLElement): (m: HeroModel) => void {
  let last = '';
  return (m) => {
    const key = JSON.stringify(m);
    if (key === last) return;
    last = key;
    host.replaceChildren(heroCard(m));
  };
}
