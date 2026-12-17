// The live wind compass on the Weather screen: a dial that turns with the phone (N stays pointing north) and an arrow
// on its rim where the wind comes from. The phone's top is the fixed mark at 12 o'clock.
import { WEATHER } from '../config';
import { compassPoint } from '../weather/now';
import { needsCalibration, windSideText, type Heading } from '../weather/compass';
import { createLiveCompass, type LiveCompass } from '../weather/compassLive';
import { h, svg } from '../ui/dom';

export interface WindCompass {
  el: HTMLElement;
  /** Where the wind comes from (°), or null with no weather yet. */
  setWind(fromDeg: number | null): void;
  start(): void;
  stop(): void;
}

const R = 120; // dial radius in the 300×300 view box

function dial(): { root: SVGSVGElement; turn: SVGGElement; wind: SVGGElement } {
  const ticks: SVGElement[] = [];
  for (let d = 0; d < 360; d += 10) {
    const long = d % 30 === 0;
    ticks.push(svg('line', { x1: 150, y1: 150 - R, x2: 150, y2: 150 - R + (long ? 14 : 7), class: long ? 'wc-tick wc-tick-l' : 'wc-tick', transform: `rotate(${d} 150 150)` }));
  }
  const letters = (['N', 'E', 'S', 'W'] as const).map((t, i) =>
    svg('text', { x: 150, y: 150 - R + 34, class: t === 'N' ? 'wc-letter wc-north' : 'wc-letter', transform: `rotate(${i * 90} 150 150)`, 'text-anchor': 'middle' }, t));
  // the wind arrow: from outside the rim pointing in, the way the wind blows
  const wind = svg('g', { class: 'wc-wind', visibility: 'hidden' },
    svg('path', { d: `M145 ${150 - R - 28} h10 v36 h11 l-16 20 l-16 -20 h11 z` }));
  const turn = svg('g', { class: 'wc-turn' }, svg('circle', { cx: 150, cy: 150, r: R, class: 'wc-face' }), ...ticks, ...letters, wind);
  const root = svg('svg', { viewBox: '0 0 300 300', class: 'wc-svg', 'aria-hidden': 'true' },
    turn,
    svg('path', { d: `M150 ${150 - R - 4} l-10 -18 h20 z`, class: 'wc-top' }),
    svg('circle', { cx: 150, cy: 150, r: 5, class: 'wc-hub' }));
  return { root, turn, wind };
}

export function createWindCompass(factory: (on: Parameters<typeof createLiveCompass>[0]) => LiveCompass = createLiveCompass): WindCompass {
  const d = dial();
  const headingText = h('p', { class: 'wc-heading' }, '');
  const side = h('p', { class: 'wc-side' }, '');
  const hint = h('p', { class: 'wc-hint' }, '');
  const allow = h('button', { type: 'button', class: 'ns-btn ns-btn-primary wc-allow', hidden: true }, 'Turn on the compass');
  const el = h('section', { class: 'td-card wc', 'aria-label': 'Wind compass' }, h('div', { class: 'wc-dial' }, d.root), headingText, side, allow, hint);
  let wind: number | null = null;
  let heading: number | null = null;

  const draw = (): void => {
    const hd = heading ?? 0;
    d.turn.setAttribute('transform', `rotate(${(-hd).toFixed(1)} 150 150)`);
    if (wind === null) { d.wind.setAttribute('visibility', 'hidden'); side.textContent = 'Wind: waiting for the weather'; return; }
    // the arrow sits at the wind's bearing on the dial (the dial itself turns with the phone)
    d.wind.setAttribute('visibility', 'visible');
    d.wind.setAttribute('transform', `rotate(${wind.toFixed(1)} 150 150)`);
    side.textContent = heading === null ? `Wind from the ${compassPoint(wind)}` : windSideText(wind, heading);
  };
  const live = factory({
    heading(hd: Heading) {
      heading = hd.deg;
      headingText.textContent = `Facing ${compassPoint(hd.deg)} · ${Math.round(hd.deg)}°`;
      hint.textContent = needsCalibration(hd, WEATHER.compass.badAccuracyDeg)
        ? 'The compass needs calibrating: wave the phone in a figure 8 a few times.'
        : 'If the compass looks off, wave the phone in a figure 8, away from metal and magnets.';
      draw();
    },
    none() {
      heading = null;
      headingText.textContent = 'North is up';
      hint.textContent = 'This device’s compass is not available here, so the dial does not turn.';
      draw();
    },
  });
  allow.addEventListener('click', () => {
    void live.requestPermission().then((ok) => {
      allow.hidden = ok;
      if (ok) live.start();
      else hint.textContent = 'The compass was not allowed. It can be allowed in the device’s settings for this site.';
    });
  });
  draw();
  return {
    el,
    setWind(fromDeg) { wind = fromDeg; draw(); },
    start() {
      if (live.needsPermission()) { allow.hidden = false; headingText.textContent = 'North is up'; return; }
      live.start();
    },
    stop() { live.stop(); },
  };
}
