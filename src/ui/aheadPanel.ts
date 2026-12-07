import { gainOverNext } from '../chart/chartMath';
import { ALERT_DISTANCE_M, MIN_ETA_SPEED_MPS, MIN_MOVING_MPS } from '../config';
import { gradeClass, gradeColor } from '../profile/grades';
import type { Store } from '../state/store';
import { makeWaypoint, setSlot } from '../state/waypoints';
import { throttle } from '../util/debounce';
import { formatDistance, formatDuration, formatElevation, formatGrade, toDisplayDistance } from '../util/units';
import { h } from './dom';

const signed = (m: number, units: 'imperial' | 'metric') =>
  `${m >= 0 ? '+' : '−'}${formatElevation(Math.abs(m), units)}`;

export function createAheadPanel(store: Store): HTMLElement {
  const banner = h('div', { class: 'ahead-banner', role: 'alert', hidden: true });
  const cards = h('div', { class: 'ahead-cards' });
  const labels = ['Distance left', 'Elevation', 'Current grade', 'Next 3 sec Δ', 'Next steep grade', 'Distance to steep'];
  const values = labels.map(() => h('strong', { class: 'essential-value' }, '—'));
  const essential = h('div', { class: 'essential-stats' }, labels.map((label, i) =>
    h('div', { class: 'essential-tile' }, h('span', { class: 'essential-label' }, label), values[i]!)));
  const root = h('div', { class: 'ahead', hidden: true, 'aria-label': "What's ahead" }, banner, essential, cards);
  const updateEssential = () => {
    const s = store.get();
    const la = s.lookahead;
    const p = s.progress;
    const u = s.units;
    const active = s.liveMode !== 'off';
    const fresh = s.position && Date.now() - s.position.timestamp < 15000;
    const speed = active && fresh ? s.speedMps : null;
    const remaining = active && p && s.profile ? Math.max(0, s.profile.stats.totalDistance - p.distanceAlong) : null;
    const prediction = speed != null && Number.isFinite(speed) && p && !p.offRoute && s.profile
      ? gainOverNext(s.profile.points, p.distanceAlong, Math.max(0, speed) * 3)
      : null;
    const valid = active && fresh && p && !p.offRoute && la;
    const texts = [
      remaining == null ? '—' : toDisplayDistance(remaining, u).toFixed(2) + (u === 'imperial' ? ' mi' : ' km'),
      valid && la ? formatElevation(la.currentElevation, u) : '—',
      valid && la ? formatGrade(la.currentGrade) : '—',
      prediction == null || !Number.isFinite(prediction) ? '—' : signed(prediction, u),
      valid && la ? (la.nextSteep ? formatGrade(la.nextSteep.avgGrade) : 'None') : '—',
      valid && la?.nextSteep ? (la.insideSteep ? 'Now' : formatDistance(Math.max(0, la.distanceToNextSteep ?? 0), u)) : '—',
    ];
    values.forEach((el, i) => { if (el.textContent !== texts[i]) el.textContent = texts[i]!; });
  };
  window.setInterval(updateEssential, 1000);
  updateEssential();

  const render = () => {
    const s = store.get();
    updateEssential();
    const la = s.lookahead;
    const prog = s.progress;
    root.hidden = s.liveMode === 'off';
    if (root.hidden || !la || !prog || !s.profile) {
      cards.replaceChildren(h('div', { class: 'ahead-wait' }, 'Waiting for position…'));
      banner.hidden = true;
      return;
    }
    const u = s.units;
    if (prog.offRoute) {
      banner.hidden = false;
      banner.replaceChildren(
        h('span', null, `Off route — ${formatDistance(prog.offsetMeters, u)} from route`),
        h(
          'button',
          {
            type: 'button',
            class: 'pp-btn',
            onclick: () => {
              const pos = store.get().position;
              if (pos) setSlot(store, 'start', 0, makeWaypoint(pos.lngLat, 'My location'));
            },
          },
          'Re-route from here',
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
          style: {
            background: gradeColor(la.currentGrade),
            color: [0, 4].includes(gradeClass(la.currentGrade)) ? '#fff' : '#1b1f24',
          },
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
  const throttled = throttle(render, 500);
  store.subscribe(['liveMode', 'lookahead', 'progress', 'units', 'speedMps'], throttled);
  render();
  return root;
}
