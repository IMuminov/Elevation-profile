// The Trips view's weather card and the wind row under the timeline (DOM from the pure TripWeather).
import { WEATHER } from '../config';
import { h } from '../ui/dom';
import { airDensityText } from './weatherText';
import { MPS_PER_MPH } from '../truck/config';
import { fmtDur, fmtTempF, fmtWind, compass } from './tripFormat';
import type { TripWeather } from './tripWeather';
import { tile } from './tripTile';
import { heightFactor } from '../weather/vector';

const credit = (src: TripWeather['source']): HTMLElement =>
  src === 'iem'
    ? h('p', { class: 'tr-hint tr-credit' }, 'Airport weather observations: Iowa Environmental Mesonet.')
    : h('p', { class: 'tr-hint tr-credit' }, 'Weather data by ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo.com'), ' (CC BY 4.0).');

export function renderWeather(w: TripWeather | null, state: 'loading' | 'failed' | 'ready', retry: () => void): HTMLElement {
  const title = h('h2', { class: 'fp-card-title' }, 'Weather along the track');
  if (state === 'loading') return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Weather' }, title, h('p', { class: 'tr-hint', role: 'status' }, 'Getting the weather…'));
  if (state === 'failed' || !w) {
    const b = h('button', { type: 'button', class: 'fin-btn' }, 'Try again');
    b.addEventListener('click', retry);
    return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Weather' }, title, h('p', { class: 'tr-hint' }, 'The weather could not be loaded. The rest of the trip is not affected.'), b);
  }
  const s = w.summary, kind = w.source === 'iem' ? 'measured' : 'estimated';
  const src = w.source === 'iem' ? 'airport observations (not at the truck)' : 'weather model (Open-Meteo)';
  const factor = heightFactor().toFixed(2);
  const head = s.headMps;
  return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Weather' }, title,
    s.windMps === null ? h('p', { class: 'tr-hint' }, 'No weather was found along this track, so still air is assumed.') : h('div', { class: 'tr-tiles' },
      tile('Wind at the truck', fmtWind(s.windMps), kind, `${src}, scaled from 10 m to the truck's height (×${factor})`, s.maxGustMps === null ? undefined : `Strongest gust ${fmtWind(s.maxGustMps)}`),
      tile(head !== null && head < 0 ? 'Tailwind' : 'Headwind', head === null ? '—' : fmtWind(Math.abs(head)), 'estimated', 'average along your heading while driving', s.crossAbsMps === null ? undefined : `Crosswind averages ${fmtWind(s.crossAbsMps)}`),
      tile('Temperature', s.tempMinC === null || s.tempMaxC === null ? '—' : Math.round(s.tempMinC) === Math.round(s.tempMaxC) ? fmtTempF(s.tempMinC) : `${fmtTempF(s.tempMinC)} – ${fmtTempF(s.tempMaxC)}`, kind, src),
      tile('Air density', s.rho === null ? '—' : `${s.rho.toFixed(3)} kg/m³`, 'estimated', 'from temperature and pressure of the weather data', airDensityText(s.rho)),
      tile('Wet road', s.wetS > 0 ? fmtDur(s.wetS) : 'None', 'estimated', `hours with at least ${WEATHER.wetMm} mm of rain in the weather data`)),
    s.noWeatherShare > 0.01 && s.windMps !== null ? h('p', { class: 'tr-hint' }, `For ${Math.round(s.noWeatherShare * 100)}% of the driving no weather was found; still air is assumed there.`) : null,
    credit(w.source));
}

/** The wind row under a timeline bar: one reading under each tick. */
export function renderWindRow(w: TripWeather, ticks: ReadonlyArray<{ ts: number; at: number }>, tzLabel: (ts: number) => string): HTMLElement | null {
  const cells = ticks.map((t) => ({ t, x: w.tickAt(t.ts) })).filter((c): c is { t: (typeof ticks)[number]; x: NonNullable<ReturnType<TripWeather['tickAt']>> } => c.x !== null);
  if (!cells.length) return null;
  const label = cells.map(({ t, x }) => `${tzLabel(t.ts)}: wind ${fmtWind(x.speedMps)} from the ${compass(x.fromDeg)}${x.tempC === null ? '' : `, ${fmtTempF(x.tempC)}`}${x.wet ? ', rain' : ''}`).join('; ');
  const row = h('div', { class: 'tr-wx', role: 'img', 'aria-label': `Weather under the bar. ${label}` },
    cells.map(({ t, x }) => {
      const arrow = h('i', { class: 'tr-arrow', style: { transform: `rotate(${Math.round(x.fromDeg + 180)}deg)` } }, '↑');
      return h('span', { style: { left: `${(t.at * 100).toFixed(2)}%` } }, arrow, `${Math.round(x.speedMps / MPS_PER_MPH)} mph`, x.tempC === null ? '' : h('em', null, fmtTempF(x.tempC)), x.wet ? h('b', { class: 'tr-rain' }, 'rain') : '');
    }));
  row.querySelectorAll('span').forEach((e) => e.setAttribute('aria-hidden', 'true'));
  return row;
}
