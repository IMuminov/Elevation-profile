// The Trips view's weather card and the wind row under the timeline (DOM from the pure TripWeather).
import { WEATHER } from '../config';
import { h } from '../ui/dom';
import { airDensityText } from './weatherText';
import { MPS_PER_MPH } from '../truck/config';
import { fmtDur, fmtTempF, fmtWind, compass } from './tripFormat';
import type { TripWeather } from './tripWeather';
import { tile } from './tripTile';
import { heightFactor } from '../weather/vector';

const credit = (w: TripWeather): HTMLElement => {
  const meteo = w.source !== 'iem' || (w.backfill !== null && w.backfill !== 'iem');
  const iem = w.source === 'iem' || w.backfill === 'iem';
  return h('p', { class: 'tr-hint tr-credit' },
    meteo ? ['Weather data by ', h('a', { href: 'https://open-meteo.com/', target: '_blank', rel: 'noopener' }, 'Open-Meteo.com'), ' (CC BY 4.0).'] : null,
    meteo && iem ? ' ' : null,
    iem ? 'Airport weather observations: Iowa Environmental Mesonet.' : null);
};

/** Where the figures come from, in words. */
function sourceText(w: TripWeather): string {
  if (w.source === 'iem') return 'airport observations (not at the truck)';
  if (w.source !== 'phone') return 'weather model (Open-Meteo)';
  const share = w.summary.liveShare, noWx = w.summary.noWeatherShare;
  if (share >= 0.99 - noWx || w.backfill === null) return 'logged by the phone every 15 min (Open-Meteo model)';
  return `logged by the phone for ${Math.round(share * 100)}% of the time, the rest from ${w.backfill === 'iem' ? 'airport observations' : 'Open-Meteo history'}`;
}

export function renderWeather(w: TripWeather | null, state: 'loading' | 'failed' | 'ready', retry: () => void): HTMLElement {
  const title = h('h2', { class: 'fp-card-title' }, 'Weather along the track');
  if (state === 'loading') return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Weather' }, title, h('p', { class: 'tr-hint', role: 'status' }, 'Getting the weather…'));
  if (state === 'failed' || !w) {
    const b = h('button', { type: 'button', class: 'fin-btn' }, 'Try again');
    b.addEventListener('click', retry);
    return h('section', { class: 'fp-card tr-sec', 'aria-label': 'Weather' }, title, h('p', { class: 'tr-hint' }, 'The weather could not be loaded. The rest of the trip is not affected.'), b);
  }
  const s = w.summary, kind = w.source === 'iem' ? 'measured' : 'estimated';
  const src = sourceText(w);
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
    credit(w));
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
