// Your day as a road (Log → Driving, owner's choice R): scroll down from the start to where the truck was parked, past
// a sign for every stop. The truck and the stop signs open the driver's view there.
import { roadItems, type DayView, type HabitsView, type RoadItem } from '../../habits/dayView';
import { h, svg } from '../../ui/dom';
import { contours, ROAD_W, roadPath, roadX, trees, type Reach, type Side } from './roadArt';
import { clock, headSign, hm, signEl, stopFace } from './signs';

/** Room each sign takes along the road (design units), its foot of clear road included. */
const ROOM: Record<Exclude<RoadItem['k'], 'leg' | 'head' | 'speed'>, number> = { stop: 235, gap: 170, past: 245, trend: 245, steady: 245, places: 385, launch: 185, end: 250 };
const START = 440, PILL = 70;

function truck(): SVGSVGElement {
  const r = (x: number, y: number, width: number, height: number, rx: number, c: string): SVGRectElement => svg('rect', { x, y, width, height, rx, class: c });
  return svg('svg', { width: 40, height: 114, viewBox: '0 0 30 86', 'aria-hidden': 'true' }, r(2, 1, 26, 58, 3, 'dr-t-box'),
    svg('path', { d: 'M3 8h24M3 20h24M3 32h24M3 44h24', class: 'dr-t-ribs' }), r(11, 59, 8, 6, 0, 'dr-t-hitch'), r(3, 64, 24, 20, 5, 'dr-t-cab'), r(5, 74, 20, 5, 2, 'dr-t-glass'));
}
const at = (x: number, y: number, cls: string, el: HTMLElement): HTMLElement => h('div', { class: `dr-at ${cls}`, style: { left: `${x}px`, top: `${y}px` } }, el);

export interface RoadOpts {
  /** The room for it (px), and the size of a design unit. */ width: number; scale: number; /** Kept clear for the bars (px). */ top: number; bottom: number;
  /** Open the driver's view: at a stop's hour, or at the start of the day. */ open(at: number | null): void;
}

export function roadView(v: DayView, all: HabitsView, o: RoadOpts): HTMLElement {
  const wide = Math.max(ROAD_W, o.width / o.scale), dx = (wide - ROAD_W) / 2;
  const items = roadItems(v, all);
  const top = o.top / o.scale;
  const reaches: Reach[] = [{ y0: 0, y1: top + START, side: 'l' }];
  const placed: { item: Exclude<RoadItem, { k: 'leg' }>; y: number; side: Side }[] = [];
  const pills: { y: number; hours: number }[] = [];
  let y = top + START, side: Side = 'l';
  for (const it of items) {
    if (it.k === 'leg') { pills.push({ y: y + PILL / 2, hours: it.hours }); y += PILL; continue; }
    if (it.k === 'head' || it.k === 'speed') continue;
    side = side === 'l' ? 'r' : 'l';
    const y1 = y + ROOM[it.k];
    reaches[reaches.length - 1]!.y1 = y - 10;
    reaches.push({ y0: y - 10, y1, side });
    placed.push({ item: it, y: y + 12, side });
    y = y1;
  }
  const height = y + 20 + o.bottom / o.scale, path = roadPath(reaches, height);
  const stroke = (cls: string): SVGPathElement => svg('path', { d: path, class: cls });
  const art = svg('svg', { class: 'dr-art', width: wide, height, viewBox: `${-dx} 0 ${wide} ${height}`, 'aria-hidden': 'true' },
    ...contours(-dx, ROAD_W + dx, height).map((c) => svg('path', { d: c.d, class: 'dr-contour', 'data-heavy': c.heavy ? '' : null })),
    svg('path', { d: trees(reaches, -dx, ROAD_W + dx, height), class: 'dr-trees' }),
    stroke('dr-r-shade'), stroke('dr-r-edge'), stroke('dr-r-line'), stroke('dr-r-bed'), stroke('dr-r-dash'));

  const speed = v.speedMph === null ? null : at(388, top + 232, 'is-r', signEl({ k: 'speed' }, v, all));
  const go = (label: string | null, cls: string, t: number | null, ...inner: (Node | string)[]): HTMLElement =>
    h('button', { type: 'button', class: cls, 'aria-label': label, onclick: () => o.open(t) }, ...inner);
  const stage = h('div', { class: 'dr-road-in', style: { width: `${wide}px`, height: `${height}px`, transform: `scale(${o.scale})` } }, art,
    h('div', { class: 'dr-road-col', style: { left: `${dx}px` } },
      at(201, top + 10, 'is-c', headSign(v, all, true)),
      at(14, top + 190, '', h('div', { class: 'dr-start' }, 'START', h('br'), clock(v.t0))),
      at(92, top + 262, 'is-c', go(`Drive this day: ${v.title}`, 'dr-truck', null, h('span', { class: 'dr-pulse' }), truck(), h('span', { class: 'dr-go' }, 'Drive this day'))),
      speed,
      ...pills.map((p) => at(roadX(reaches, p.y), p.y, 'is-m', h('div', { class: 'dr-pill' }, `${hm(p.hours)} driving`))),
      ...placed.map(({ item, y: py, side: s }) => {
        // the sign stands across from the road
        const x = s === 'r' ? 12 : 390, cls = s === 'r' ? '' : 'is-r';
        if (item.k !== 'stop') return at(x, py, cls, signEl(item, v, all));
        return at(x, py, cls, go(null, 'dr-stop', item.part.a, stopFace(item.n, item.part, v.usual)));
      })));
  return h('div', { class: 'dr-road-size', style: { height: `${height * o.scale}px` } }, stage);
}
