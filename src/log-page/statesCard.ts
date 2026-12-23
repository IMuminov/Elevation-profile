// "76% of your diesel comes from Texas, Oklahoma and Missouri": the map of the states the diesel is bought in, darker
// where more of it is, and what a gallon costs in each against the average (Fill-ups page, 2026-12-23).
import { usMap } from '../chart/usMap';
import { LOG_UI } from '../config';
import { shadeOf, stateName, statesHeadline, type StateShare, type StateSummary } from '../fuel/fillupStates';
import { pricePerGal } from '../fuel/fillups';
import type { StateShape } from '../live/stateLines';
import { h, svg } from '../ui/dom';
import { icon } from '../ui/icons';

const pct = (share: number): string => { const n = Math.round(share * 100); return n < 1 ? 'under 1%' : `${n}%`; };
const nameOf = (s: StateShare): string => (s.code === null ? 'Place not known' : stateName(s.code));

function stateRow(s: StateShare): HTMLElement {
  const cents = Math.round(Math.abs(s.diff) * 100);
  const tone = cents === 0 ? null : s.diff < 0 ? 'ok' : 'over';
  return h('li', { class: 'lg-state', 'data-state': s.code },
    h('span', { class: 'lg-state-l' }, h('strong', null, nameOf(s)), h('span', null, `${s.count} fill-up${s.count === 1 ? '' : 's'} · ${pct(s.share)} of your diesel`)),
    h('span', { class: 'lg-state-r' }, h('strong', null, pricePerGal(s.price)), h('span', { 'data-tone': tone }, cents === 0 ? 'at average' : `${cents}¢ ${s.diff < 0 ? 'under' : 'over'}`)));
}

function mapOf(s: StateSummary, shapes: readonly StateShape[]): HTMLElement {
  const m = usMap(shapes, LOG_UI.mapWidth);
  const known = s.states.filter((x) => x.code !== null);
  const by = new Map(known.map((x) => [x.code, x]));
  const most = known[0]?.share ?? 1;
  const top = new Set(known.slice(0, LOG_UI.headStates).map((x) => x.code));
  const paths = m.states.map((p) => { const x = by.get(p.code); return svg('path', { d: p.d, class: 'lg-map-state', 'data-code': p.code, 'data-shade': x ? shadeOf(x.share, most, LOG_UI.mapShades) : null }); });
  const labels = m.states.filter((p) => top.has(p.code)).map((p) => svg('text', { x: p.label[0].toFixed(1), y: p.label[1].toFixed(1), class: 'lg-map-label', 'data-shade': shadeOf(by.get(p.code)!.share, most, LOG_UI.mapShades) }, p.code));
  return h('div', { class: 'lg-map' },
    svg('svg', { viewBox: `0 0 ${m.width} ${m.height.toFixed(1)}`, role: 'img', 'aria-label': `Map: ${known.map((x) => `${stateName(x.code!)} ${pct(x.share)}`).join(', ')}` }, ...paths, ...labels),
    h('div', { class: 'lg-key', 'aria-hidden': 'true' }, 'Bought less', Array.from({ length: LOG_UI.mapShades }, (_, i) => h('span', { class: 'lg-swatch', 'data-shade': String(i) })), 'more'));
}

/** Every state, for the screen behind "All states". */
export const statesScreen = (s: StateSummary): HTMLElement =>
  h('div', { class: 'ns-content' }, h('div', { class: 'lg-card' }, h('ul', { class: 'lg-states' }, s.states.map(stateRow))), h('p', { class: 'lg-note' }, averageNote(s)));

const averageNote = (s: StateSummary): string => `Under and over: against your average of ${pricePerGal(s.avgPrice)} a gallon, over the last 12 months.`;

/** `shapes`: the outlines, null while they load, 'failed' when they could not be read (the list stands without the map). */
export function statesCard(s: StateSummary, shapes: readonly StateShape[] | null | 'failed', openAll: () => void): HTMLElement {
  const head = statesHeadline(s, LOG_UI.headStates);
  const rest = s.states.length > LOG_UI.stateRows;
  return h('section', { class: 'lg-card lg-states-card', 'data-card': 'states', 'aria-label': 'Where you buy' },
    h('h2', { class: 'lg-head' }, head ?? 'Where you buy your diesel'),
    head === null ? h('p', { class: 'lg-none' }, 'The places of these fill-ups name no state.')
      : shapes === 'failed' ? h('p', { class: 'lg-none' }, 'The map could not load.')
        : shapes ? mapOf(s, shapes) : h('div', { class: 'lg-map lg-map-wait', 'aria-hidden': 'true' }),
    h('ul', { class: 'lg-states' }, s.states.slice(0, LOG_UI.stateRows).map(stateRow)),
    rest ? h('button', { type: 'button', class: 'lg-more', 'data-fkey': 'states', onclick: openAll }, h('span', null, `All ${s.states.filter((x) => x.code !== null).length} states`), icon('chevronRight', 18)) : null,
    h('p', { class: 'lg-note' }, averageNote(s)));
}
