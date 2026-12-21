// "Along the route" on the Weather screen: for each place on the route on the map (where the truck is, every 50 mi, the
// end), the time the truck gets there in that place's own time, and the forecast for that hour: sky, temperature, wind,
// and a warning for snow, ice, storms, strong wind or fog. While not driving the route, "Leaving" sets the start time.
import type { RouteWeatherRow, RouteWeatherService, RouteWeatherState } from '../weather/routeForecastService';
import { HAZARD_TEXT, arrivalText, inText, milesText, skyText, tempText, windText } from '../weather/routeForecast';
import { conditionGlyph } from '../weather/now';
import { h } from '../ui/dom';
import { rememberPlace } from '../finance-page/keepPlace';

export interface RouteWeatherSection {
  el: HTMLElement;
  draw(): void;
}

/** A datetime-local value for `ts` in the device's time ("2026-12-18T14:30"). */
export function localInputValue(ts: number): string {
  const d = new Date(ts - new Date(ts).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

function rowView(r: RouteWeatherRow, now: number): HTMLElement {
  const x = r.hour;
  const place = r.place ?? (r.cp.kind === 'end' ? 'End of the route' : r.cp.kind === 'start' ? 'Start of the route' : `Mile ${milesText(r.cp.alongM).replace(' mi', '')}`);
  const when = r.cp.kind === 'here' ? 'Now' : arrivalText(r.cp.arriveTs, now, r.timezone);
  const sub = r.cp.kind === 'here' ? null : [inText(r.cp.arriveTs - now), milesText(r.cp.aheadM)];
  return h('li', { class: 'rw-row', dataset: { kind: r.cp.kind, ...(r.hazards.length ? { hazard: r.hazards[0]! } : {}) } },
    h('div', { class: 'rw-when' }, h('span', { class: 'rw-time' }, when), sub ? h('span', { class: 'rw-in' }, sub[0], h('span', { class: 'rw-sep' }, ' · '), h('span', { class: 'rw-mi' }, sub[1])) : null),
    h('div', { class: 'rw-mid' },
      h('span', { class: 'rw-place' }, place),
      h('span', { class: 'rw-cond' }, x ? skyText(x) : 'Too far ahead for a forecast'),
      x && windText(x) ? h('span', { class: 'rw-wind' }, `Wind ${windText(x)}`) : null,
      r.hazards.length ? h('span', { class: 'rw-haz' }, r.hazards.map((z) => HAZARD_TEXT[z]).join(' · ')) : null),
    h('div', { class: 'rw-wx' },
      h('span', { class: 'rw-glyph', 'aria-hidden': 'true' }, x ? conditionGlyph(x.code, x.isDay) : ''),
      h('span', { class: 'rw-temp' }, x ? tempText(x) : '')));
}

/** The first warning on the way, in a line: "Snow at Laramie, WY · Sat 06:10 MST". */
export function warningText(rows: readonly RouteWeatherRow[], now: number): string | null {
  const r = rows.find((x) => x.hazards.length);
  if (!r) return null;
  const where = r.cp.kind === 'here' ? 'where you are' : `at ${r.place ?? `mile ${milesText(r.cp.alongM).replace(' mi', '')}`}`;
  const when = r.cp.kind === 'here' ? 'now' : arrivalText(r.cp.arriveTs, now, r.timezone);
  const more = rows.filter((x) => x.hazards.length).length - 1;
  return `${HAZARD_TEXT[r.hazards[0]!]} ${where} · ${when}${more > 0 ? ` (and ${more} more place${more > 1 ? 's' : ''})` : ''}`;
}

export function routeWeatherSection(o: {
  svc: Pick<RouteWeatherService, 'get' | 'subscribe'>;
  now(): number;
  rests: boolean;
  setRests(on: boolean): void;
  setLeaveAt(ts: number | null): void;
}): RouteWeatherSection {
  const note = h('p', { class: 'rw-note' });
  const warn = h('p', { class: 'rw-warn', role: 'status' });
  const list = h('ol', { class: 'rw-list' });
  const foot = h('p', { class: 'wx-when rw-foot' });
  const leave = h('input', { type: 'datetime-local', class: 'rw-leave-input', id: 'rw-leave', step: 300 });
  leave.addEventListener('change', () => {
    const t = leave.value ? new Date(leave.value).getTime() : NaN;
    o.setLeaveAt(Number.isFinite(t) ? t : null);
    draw();
  });
  const now0 = h('button', { type: 'button', class: 'rw-now-btn', onclick: () => { leave.value = ''; o.setLeaveAt(null); draw(); } }, 'Now');
  const leaveRow = h('div', { class: 'rw-leave' }, h('label', { for: 'rw-leave' }, 'Leaving'), leave, now0);
  const rests = h('input', { type: 'checkbox', id: 'rw-rests', checked: o.rests });
  rests.addEventListener('change', () => o.setRests(rests.checked));
  const restRow = h('div', { class: 'rw-rests' }, rests, h('label', { for: 'rw-rests' }, 'Count rest breaks (30 min after 8 h of driving, 10 h after 11 h)'));
  const el = h('section', { class: 'td-card rw-card', 'aria-label': 'Weather along the route' },
    h('h2', { class: 'rw-title' }, 'Along the route'), note, leaveRow, restRow, warn, list, foot);

  let key = '';
  let shown = 0;
  const draw = (): void => {
    const s: RouteWeatherState = o.svc.get();
    const now = o.now();
    leaveRow.hidden = s.live || s.status === 'no-route';
    restRow.hidden = s.status === 'no-route';
    now0.setAttribute('aria-pressed', String(!leave.value));
    leave.min = localInputValue(now - 60_000);
    note.textContent = s.status === 'no-route'
      ? 'No route on the map. Open a load\'s route, or plan one on the Map, to see the weather on the way.'
      : s.live
        ? 'The weather where you will be, at the time you get there, from where you are now.'
        : 'The weather where you will be, at the time you get there, if you leave at the time below.';
    const w = s.status === 'ready' ? warningText(s.rows, now) : null;
    warn.hidden = !w;
    warn.textContent = w ? `⚠️ ${w}` : '';
    // While the forecast is loading again (a retry, a changed route) the rows already shown stay: emptying the list would
    // shrink the page and the browser would throw the reader back to the top.
    const hold = s.status !== 'ready' && s.status !== 'no-route' && shown > 0;
    const rows = s.status === 'ready' ? s.rows : [];
    // rebuilt only when what it shows changes (the screen redraws on every GPS fix)
    const k = JSON.stringify(rows.map((r) => [r.cp.kind, r.place, r.timezone, r.hour, r.hazards, Math.round(r.cp.arriveTs / 60_000), Math.round(r.cp.aheadM / 1609)]).concat([Math.floor(now / 60_000)]));
    if (!hold && k !== key) {
      key = k;
      const restore = rememberPlace(el);
      list.replaceChildren(...rows.map((r) => rowView(r, now)));
      restore();
      shown = rows.length;
    }
    foot.textContent = s.status === 'loading' ? 'Loading the forecast along the route…'
      : s.status === 'error' ? (s.problem ?? 'The forecast along the route could not load.')
        : s.status === 'ready' ? `Forecast: Open-Meteo · times at the router's average pace${s.problem ? ` · ${s.problem}` : ''}` : '';
  };
  draw();
  return { el, draw };
}
