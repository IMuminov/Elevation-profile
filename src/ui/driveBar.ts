// The drive bar: what the Elevation view shows while driving. A slim column of pictures down the left edge of the chart:
// the air temperature, the wind, the grade under the truck, and an amber sign for each weather danger here (snow, strong
// wind, black ice, fog, thunderstorm, very cold). Words are only for screen readers. When the truck leaves the route a
// notice runs across the top of the chart with a button to ask for a new route (src/live/autoReroute.ts). Hidden when not driving.
// The column floats over the left edge of the panel's body: the rest of the body steps right of it (mappage.css).
import { LIVE_TICK_MS } from '../config';
import { driveReadings } from '../live/driveReadings';
import { railWeather, type RailWeather, type Sign } from '../live/driveWeather';
import { signedGradeClass } from '../profile/gradeStrip';
import type { Store } from '../state/store';
import { throttle } from '../util/debounce';
import type { WeatherNowService } from '../weather/nowService';
import { h } from './dom';
import { signedGradeVar } from './gradeTokens';
import { icon, type IconName } from './icons';

export interface DriveBarOptions {
  /** Ask for a new route from the current position (the automatic reroute, by hand). */
  rerouteNow(): void;
  /** The weather where the truck is (null: the bar shows no weather). */
  weather: Pick<WeatherNowService, 'get' | 'subscribe' | 'refresh'> | null;
}

/** The weather service decides whether a new reading is due (time, distance); the bar only asks this often. */
const WEATHER_LOOK_MS = 30_000;
/** No weather yet but a position: try again this soon (a failed try, or the first fix came late). */
const WEATHER_RETRY_MS = 5_000;
const ARROW = { up: '▲', down: '▼', level: '' } as const;
const DIR_WORD = { up: 'uphill', down: 'downhill', level: 'level' } as const;
const SIGN_ICON: Record<Sign, IconName> = { ice: 'ice', snow: 'snow', storm: 'storm', wind: 'wind', fog: 'fog', 'heavy-rain': 'rain', cold: 'cold' };

export interface DriveBar {
  /** The column of pictures (floats over the left edge of the chart panel's body). */
  bar: HTMLElement;
  /** The off-route notice: a full-width line above the chart, shown only when the truck has left the route. */
  notice: HTMLElement;
}

export function createDriveBar(store: Store, opts: DriveBarOptions): DriveBar {
  const cell = (key: string, glyph: IconName | null) => {
    const num = h('span', { class: 'db-num' }, '—');
    const sub = h('span', { class: 'db-sub' });
    const sr = h('span', { class: 'sr-only' });
    const el = h('div', { class: `db-cell db-${key}`, 'data-key': key }, glyph ? icon(glyph, 20) : null, num, sub, sr);
    return { el, num, sub, sr };
  };
  const temp = cell('temp', 'thermometer');
  const wind = cell('wind', 'wind');
  const grade = cell('grade', null);
  const signs = h('div', { class: 'db-signs', role: 'status', 'aria-label': 'Weather warnings' });
  const gps = h('div', { class: 'db-gps', role: 'status', hidden: true }, icon('satellite', 22), h('span', { class: 'sr-only' }, 'Waiting for GPS'));
  const root = h('section', { class: 'drive-bar', 'aria-label': 'Driving', hidden: true }, gps, temp.el, wind.el, grade.el, signs);
  const offText = h('span', { class: 'db-off-text' });
  const offBtn = h('button', { type: 'button', class: 'db-off-btn', onclick: () => opts.rerouteNow() });
  const off = h('div', { class: 'db-off', role: 'alert', hidden: true }, offText, offBtn);
  // the column starts below the notice when there is one
  new ResizeObserver(() => root.style.setProperty('--db-off-h', off.hidden ? '0px' : `${off.offsetHeight + 6}px`)).observe(off);

  const set = (el: HTMLElement, text: string) => { if (el.textContent !== text) el.textContent = text; };

  const putGrade = (v: ReturnType<typeof driveReadings>['grade']) => {
    const arrow = v.dir ? ARROW[v.dir] : '';
    set(grade.num, arrow ? `${arrow}${v.text.replace(/^[+−\s]+/, '')}` : v.text.replace(/^[+−\s]+/, ''));
    set(grade.sr, v.dir && v.dir !== 'level' ? `${DIR_WORD[v.dir]} grade` : 'grade');
    const cls = v.value != null ? signedGradeClass(v.value) : 0;
    const color = cls !== 0 ? signedGradeVar(cls > 0 ? 2 : -2) : '';
    if (grade.num.style.color !== color) grade.num.style.color = color;
    const level = v.level == null ? '' : String(v.level);
    if (grade.el.dataset.level !== level) grade.el.dataset.level = level;
  };

  let lastSigns = '';
  const putWeather = (w: RailWeather, windStrong: boolean) => {
    set(temp.num, w.temp);
    set(temp.sr, 'Temperature');
    set(wind.num, w.wind);
    set(wind.sub, w.windUnit);
    set(wind.sr, 'Wind speed');
    wind.el.classList.toggle('is-warn', windStrong);
    const key = w.signs.map((x) => x.sign).join();
    if (key === lastSigns) return;
    lastSigns = key;
    signs.replaceChildren(...w.signs.map((x) => h('span', { class: 'db-sign', 'data-sign': x.sign, role: 'img', 'aria-label': x.name, title: x.name }, icon(SIGN_ICON[x.sign], 26))));
  };

  // ask for the weather now and then; the service itself decides whether a new reading is due
  let asked = 0;
  const ask = () => { asked = Date.now(); void opts.weather?.refresh(); };
  let shown = false;
  const render = () => {
    const s = store.get();
    const on = s.liveMode !== 'off';
    if (on !== shown) {
      shown = on;
      root.hidden = !on;
      document.documentElement.toggleAttribute('data-driving', on); // decorations hold still (components.css)
      if (!on) off.hidden = true;
      if (on) ask();
      window.dispatchEvent(new Event('ep:layout'));
    }
    if (!on) return;
    // the first GPS fix may come after the bar opened: ask again as soon as there is a place and no weather yet
    if (opts.weather && s.position && !opts.weather.get().weather && Date.now() - asked >= WEATHER_RETRY_MS) ask();
    const r = driveReadings(s, Date.now());
    putGrade(r.grade);
    const rw = railWeather(opts.weather?.get().weather ?? null, Date.now(), s.units);
    putWeather(rw, rw.signs.some((x) => x.sign === 'wind'));
    off.hidden = !r.offRoute;
    if (r.offRoute) {
      offText.textContent = r.offRoute.finding ? `${r.offRoute.text} · finding a new route…` : r.offRoute.failed ? `${r.offRoute.text} · no new route yet` : r.offRoute.text;
      offBtn.textContent = r.offRoute.finding ? 'Finding…' : 'New route from here';
      offBtn.disabled = r.offRoute.finding;
    }
    gps.hidden = !r.waiting || !!r.offRoute;
    root.classList.toggle('is-waiting', r.waiting);
  };
  const throttled = throttle(render, 250);
  store.subscribe(['liveMode', 'lookahead', 'progress', 'position', 'units', 'profile', 'routes', 'activeRouteIndex', 'rerouteStatus'], throttled);
  opts.weather?.subscribe(throttled);
  // a position grows old without a new one arriving, and the weather is due again: look again on the clock while driving
  window.setInterval(() => {
    if (!shown) return;
    render();
    if (Date.now() - asked >= WEATHER_LOOK_MS) ask();
  }, LIVE_TICK_MS);
  render();
  return { bar: root, notice: off };
}
