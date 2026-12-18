// The pictures on the Weather screen's big card: plain SVG coloured by the theme (classes in today.css), moving gently
// with CSS (still under Reduce Motion). Random-looking scatter comes from a fixed seed, so a card looks the same each time.
import { svg } from '../ui/dom';

type El = SVGElement;

function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16_807) % 2_147_483_647) / 2_147_483_647;
}

/** Delay and length of a moving part, set through the style object (no style attribute). */
function moving<T extends SVGElement>(el: T, durS: number, delayS: number): T {
  el.style.animationDuration = `${durS.toFixed(1)}s`;
  el.style.animationDelay = `-${delayS.toFixed(1)}s`;
  return el;
}

const wrap = (cls: string, viewBox: string, label: string | null, ...kids: El[]): SVGSVGElement =>
  svg('svg', { class: `wxa ${cls}`, viewBox, preserveAspectRatio: 'xMidYMid meet', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) }, ...kids);

/** Sun (or moon and stars at night), a drifting cloud, soft hills and the road. */
export function artSky(night: boolean): SVGSVGElement {
  const r = seeded(11);
  const sky: El[] = night
    ? [
        ...Array.from({ length: 14 }, () => moving(svg('circle', { class: 'wxa-star', cx: Math.round(r() * 340 + 10), cy: Math.round(r() * 80 + 8), r: r() > 0.6 ? 1.8 : 1.2 }), 1.8, r() * 2)),
        svg('path', { class: 'wxa-moon', d: 'M282 24a30 30 0 1 0 26 44 24 24 0 1 1-26-44z' }),
      ]
    : [
        svg('g', { transform: 'translate(278 52)' },
          svg('g', { class: 'wxa-rays' }, ...Array.from({ length: 12 }, (_, i) => svg('line', { x1: 0, y1: -40, x2: 0, y2: -50, transform: `rotate(${i * 30})` }))),
          svg('circle', { class: 'wxa-sun', r: 28 })),
      ];
  return wrap('wxa-sky', '0 0 360 170', null, ...sky,
    svg('g', { class: 'wxa-cloud' }, svg('path', { d: 'M74 70h56a16 16 0 0 0 0-32 24 24 0 0 0-45 6 13 13 0 0 0-11 26z' })),
    svg('path', { class: 'wxa-hill1', d: 'M0 134 C60 96 120 102 180 116 S300 94 360 106 V170 H0z' }),
    svg('path', { class: 'wxa-hill2', d: 'M0 152 C80 124 170 134 240 144 S320 134 360 140 V170 H0z' }),
    svg('path', { class: 'wxa-road', d: 'M150 170 L190 120 L198 120 L214 170z' }),
    svg('path', { class: 'wxa-lane', d: 'M194 124v6M193 138v8M191 156v10' }));
}

/** Snow falling (or rain, with a flash for storms) behind the whole card. */
export function artFall(kind: 'snow' | 'rain' | 'storm'): SVGSVGElement {
  const r = seeded(kind === 'snow' ? 7 : 5);
  const kids: El[] = kind === 'snow'
    ? Array.from({ length: 56 }, () => moving(svg('circle', { class: 'wxa-flake', cx: Math.round(r() * 360), cy: Math.round(190 + r() * 210), r: [1.5, 2, 2.5, 3][Math.floor(r() * 4)]!, opacity: [0.5, 0.7, 0.9][Math.floor(r() * 3)]! }), 3 + r() * 3.5, r() * 6))
    : Array.from({ length: 46 }, () => moving(svg('path', { class: 'wxa-drop', d: `M${Math.round(r() * 380)} ${Math.round(190 + r() * 210)}l-5 14` }), 0.7 + r() * 0.5, r() * 1.2));
  if (kind === 'storm') kids.push(svg('path', { class: 'wxa-bolt', d: 'M300 40l-22 46h16l-12 40 34-54h-17l13-32z' }));
  return wrap('wxa-fall', '0 0 360 400', null, ...kids);
}

/** Fog: soft bands drifting across. */
export function artFog(): SVGSVGElement {
  return wrap('wxa-fog', '0 0 360 150', null, ...[20, 50, 80, 110].map((y, i) =>
    moving(svg('rect', { class: 'wxa-band', x: -40 + (i % 2) * 30, y, width: 360, height: 18, rx: 9 }), 7 + i * 1.5, i * 2)));
}

/**
 * The truck seen from above with the wind blowing at it. `relDeg`: where the wind comes from against the truck's nose
 * (0 head-on, 90 from the right, 270 from the left); null: no direction.
 */
export function artWind(relDeg: number | null, label: string): SVGSVGElement {
  const streaks = [[-130, -50, 60, 3], [-120, -18, 70, 3], [-135, 14, 55, 3], [-125, 46, 65, 3], [-100, -34, 45, 2], [-110, 30, 45, 2]] as const;
  const blow = relDeg === null ? null : svg('g', { transform: `rotate(${Math.round(relDeg - 270)} 180 90)` },
    ...streaks.map(([x, y, l, w], i) => moving(svg('path', { class: `wxa-gust${w === 2 ? ' wxa-gust-lite' : ''}`, d: `M${180 + x} ${90 + y}h${l}`, 'stroke-width': w }), 2.4, i * 0.4)),
    svg('path', { class: 'wxa-wind-arrow', d: 'M96 90h44M128 80l12 10-12 10' }));
  return wrap('wxa-windpic', '0 0 360 180', label,
    svg('rect', { class: 'wxa-lanebg', x: 148, y: 0, width: 64, height: 180 }),
    svg('path', { class: 'wxa-lane', d: 'M180 6v18M180 44v18M180 82v18M180 120v18M180 158v18' }),
    svg('g', { class: 'wxa-rig' }, svg('rect', { class: 'wxa-trailer', x: 169, y: 62, width: 22, height: 92, rx: 3 }), svg('rect', { class: 'wxa-cab', x: 170, y: 38, width: 20, height: 20, rx: 4 })),
    ...(blow ? [blow] : []));
}

/** A dark road with a glassy sheen sliding over it. */
export function artIce(): SVGSVGElement {
  const road = 'M150 0 L210 0 L340 160 L20 160z';
  return wrap('wxa-ice', '0 0 360 160', 'A dark road with a glassy sheen: black ice',
    svg('defs', null, svg('clipPath', { id: 'wxa-road-clip' }, svg('path', { d: road }))),
    svg('path', { class: 'wxa-asphalt', d: road }),
    svg('g', { 'clip-path': 'url(#wxa-road-clip)' },
      svg('path', { class: 'wxa-glaze', d: 'M170 56 C196 70 220 66 250 94 C220 114 160 104 130 132 C110 112 140 74 170 56z' }),
      svg('g', { class: 'wxa-shine' }, svg('path', { d: 'M230 0 L270 0 L190 160 L150 160z' }))),
    svg('path', { class: 'wxa-lane', d: 'M180 6v14M180 38v20M180 80v24M180 126v28' }));
}

/** Frost twinkling behind the cold card, or the heat shimmering behind the hot one. */
export function artAir(kind: 'cold' | 'hot'): SVGSVGElement {
  const r = seeded(kind === 'cold' ? 3 : 9);
  const kids: El[] = kind === 'cold'
    ? Array.from({ length: 26 }, () => moving(svg('circle', { class: 'wxa-frost', cx: Math.round(r() * 350 + 5), cy: Math.round(r() * 150 + 5), r: [1.2, 1.6, 2][Math.floor(r() * 3)]! }), 1.8, r() * 2))
    : [0, 1, 2].map((i) => moving(svg('path', { class: 'wxa-heat', d: `M${200 + i * 40} 150c-10-20 10-30 0-50s10-30 0-50` }), 2.6, i * 0.8));
  return wrap('wxa-air', '0 0 360 400', null, ...kids);
}

/** Bars per place (0..1), the strong ones stronger, an optional dashed line with its label, and labels under. */
export function barChart(bars: ReadonlyArray<{ v: number; strong: boolean }>, line: { at: number; label: string } | null, ticks: readonly string[], label: string): SVGSVGElement {
  const W = 330, H = 56, n = Math.max(bars.length, 1), step = W / n, bw = Math.max(4, Math.min(28, step - 4));
  const kids: El[] = bars.map((b, i) => svg('rect', { class: b.strong ? 'wxa-bar wxa-bar-on' : 'wxa-bar', x: (i * step + (step - bw) / 2).toFixed(1), y: (H - Math.max(b.v, 0.05) * H).toFixed(1), width: bw.toFixed(1), height: (Math.max(b.v, 0.05) * H).toFixed(1), rx: 3 }));
  if (line) {
    const y = (H - Math.min(line.at, 1) * H).toFixed(1);
    kids.push(svg('line', { class: 'wxa-mark', x1: 0, y1: y, x2: W, y2: y }), svg('text', { class: 'wxa-mark-text', x: W, y: Number(y) - 4, 'text-anchor': 'end' }, line.label));
  }
  kids.push(...tickText(ticks, W, H + 16));
  return wrap('wxa-chart', `0 0 ${W} ${H + 20}`, label, ...kids);
}

/** The temperature place by place, with a dashed threshold. */
export function tempChart(temps: readonly number[], mark: { c: number; label: string } | null, ticks: readonly string[], label: string): SVGSVGElement {
  const W = 330, H = 86, lo = Math.min(...temps, mark?.c ?? Infinity) - 2, hi = Math.max(...temps, mark?.c ?? -Infinity) + 2;
  const y = (c: number): number => 6 + ((hi - c) / (hi - lo || 1)) * (H - 12);
  const x = (i: number): number => 8 + (i * (W - 16)) / Math.max(temps.length - 1, 1);
  const k = temps.indexOf(Math.min(...temps));
  const kids: El[] = [];
  if (mark) kids.push(svg('line', { class: 'wxa-mark', x1: 0, y1: y(mark.c).toFixed(1), x2: W, y2: y(mark.c).toFixed(1) }), svg('text', { class: 'wxa-mark-text', x: W, y: (y(mark.c) - 4).toFixed(1), 'text-anchor': 'end' }, mark.label));
  kids.push(svg('path', { class: 'wxa-temp', d: `M${temps.map((c, i) => `${x(i).toFixed(1)} ${y(c).toFixed(1)}`).join(' L')}` }),
    ...temps.map((c, i) => svg('circle', { class: i === k ? 'wxa-dot wxa-dot-on' : 'wxa-dot', cx: x(i).toFixed(1), cy: y(c).toFixed(1), r: 4 })));
  kids.push(...tickText(ticks, W, H + 16));
  return wrap('wxa-chart', `0 0 ${W} ${H + 20}`, label, ...kids);
}

function tickText(ticks: readonly string[], W: number, y: number): El[] {
  return ticks.map((t, i) => svg('text', { class: 'wxa-tick', x: ticks.length === 1 ? 0 : (i * W) / (ticks.length - 1), y, 'text-anchor': i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle' }, t));
}
