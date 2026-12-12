import { ALERT_DISTANCE_M, MIN_ETA_SPEED_MPS, MIN_MOVING_MPS } from '../config';
import { gradeClass } from '../profile/grades';
import { gradeClassColors, inkOn } from './gradeTokens';
import type { Store } from '../state/store';
import { throttle } from '../util/debounce';
import { formatDistance, formatDuration, formatElevation, formatGrade } from '../util/units';
import { h } from './dom';

const signed = (m: number, units: 'imperial' | 'metric') =>
  `${m >= 0 ? '+' : '−'}${formatElevation(Math.abs(m), units)}`;

export interface AheadPanel {
  /** Off-route banner: shown above the stats strip while driving. */
  banner: HTMLElement;
  /** Secondary look-ahead cards (behind the "Trip details" disclosure). */
  cards: HTMLElement;
}

export interface AheadPanelOptions {
  /** Ask for a new route from the current position (the automatic reroute, by hand). */
  rerouteNow(): void;
}

export function createAheadPanel(store: Store, opts: AheadPanelOptions): AheadPanel {
  const banner = h('div', { class: 'ahead-banner', role: 'alert', hidden: true });
  const cards = h('div', { class: 'ahead-cards' });
  const root = h('div', { class: 'ahead', 'aria-label': "What's ahead" }, cards);
  const render = () => {
    const s = store.get();
    const la = s.lookahead;
    const prog = s.progress;
    if (s.liveMode === 'off' || !la || !prog || !s.profile) {
      cards.replaceChildren(
        h('div', { class: 'ahead-wait' }, s.liveMode === 'off' ? 'Start live GPS or Simulate to see what is ahead.' : 'Waiting for position…'),
      );
      banner.hidden = true;
      return;
    }
    const u = s.units;
    if (prog.offRoute) {
      banner.hidden = false;
      const finding = s.rerouteStatus === 'loading';
      banner.replaceChildren(
        h(
          'span',
          null,
          `Off route — ${formatDistance(prog.offsetMeters, u)} from route${finding ? ' · finding a new route…' : s.rerouteStatus === 'failed' ? ' · new route failed' : ''}`,
        ),
        h(
          'button',
          { type: 'button', class: 'pp-btn', disabled: finding, onclick: () => opts.rerouteNow() },
          finding ? 'Re-routing…' : 'Re-route from here',
        ),
      );
    } else banner.hidden = true;

    const total = s.profile.stats.totalDistance;
    const remaining = total - prog.distanceAlong;
    const moving = (s.speedMps ?? 0) > MIN_MOVING_MPS;
    const eta = moving ? formatDuration(remaining / Math.max(s.speedMps!, MIN_ETA_SPEED_MPS)) : null;
    const win = formatDistance(la.windowEnd - prog.distanceAlong, u);

    const now = h(
      'div',
      { class: 'ahead-card' },
      h('span', { class: 'ahead-label' }, 'Now'),
      h('strong', { class: 'ahead-big' }, formatElevation(la.currentElevation, u)),
      h(
        'span',
        {
          class: 'grade-pill',
          style: (() => {
            const bg = gradeClassColors()[gradeClass(la.currentGrade)]!;
            return { background: bg, color: inkOn(bg) };
          })(),
        },
        `${la.currentGrade >= 0 ? '▲' : '▼'} ${formatGrade(Math.abs(la.currentGrade)).replace('+', '')}`,
      ),
      h('small', null, `${formatDistance(remaining, u)} to go${eta ? ` · ETA ${eta}` : ''}`),
    );
    const nextN = h(
      'div',
      { class: 'ahead-card' },
      h('span', { class: 'ahead-label' }, `Next ${win}`),
      h('strong', { class: 'ahead-big' }, signed(la.netChange, u)),
      h('small', null, `▲ ${formatElevation(la.totalClimb, u)} · ▼ ${formatElevation(la.totalDescent, u)}`),
    );
    let steepText = 'No steep grades ahead';
    let near = false;
    if (la.nextSteep) {
      const seg = la.nextSteep;
      const len = formatDistance(seg.endD - seg.startD, u);
      const dir = seg.avgGrade >= 0 ? '▲' : '▼';
      const gr = `${dir} ${Math.abs(seg.avgGrade).toFixed(1)} % ${seg.avgGrade >= 0 ? 'upgrade' : 'downgrade'}`;
      if (la.insideSteep) {
        steepText = `${gr} — now on it, ${formatDistance(Math.max(0, seg.endD - prog.distanceAlong), u)} left`;
        near = true;
      } else {
        steepText = `${gr} in ${formatDistance(la.distanceToNextSteep ?? 0, u)} — ${len} long`;
        near = (la.distanceToNextSteep ?? Infinity) <= ALERT_DISTANCE_M;
      }
    }
    const steep = h(
      'div',
      { class: `ahead-card steep${near ? ' near' : ''}` },
      h('span', { class: 'ahead-label' }, 'Next steep grade'),
      h('strong', { class: 'ahead-med' }, steepText),
    );
    const high = h(
      'div',
      { class: 'ahead-card' },
      h('span', { class: 'ahead-label' }, 'Highest ahead'),
      h(
        'strong',
        { class: 'ahead-med' },
        `${formatElevation(la.highest.e, u)} in ${formatDistance(Math.max(0, la.highest.d - prog.distanceAlong), u)}`,
      ),
    );
    cards.replaceChildren(now, nextN, steep, high);
  };
  const throttled = throttle(render, 250);
  store.subscribe(['liveMode', 'lookahead', 'progress', 'units', 'speedMps', 'rerouteStatus'], throttled);
  render();
  return { banner, cards: root };
}
