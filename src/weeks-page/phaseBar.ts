// The trip in time (docs/WEEKS_TRIPS_PLAN.md §6.3 sections 4–5): the phase bar (three colours, lengths by time, each
// labelled with its length) and a row per phase with its four moments and where each came from; the trip chart sits
// under the bar (`tripChart.ts`). `phaseRows` and `momentRows` are pure.
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import type { At, Phase, PhaseKind, Trip } from '../work/types';
import { tripZones } from '../work/zones';
import { dayTime, hoursText, MOMENT_SRC, numMiles, WORDS } from './words';

const PHASE_WORD: Record<PhaseKind, string> = { pickup: 'At the shipper', loaded: 'Loaded', delivery: 'At the receiver' };
const PHASE_COLOR: Record<PhaseKind, string> = { pickup: 'var(--c-start)', loaded: 'var(--c-primary)', delivery: 'var(--c-end)' };

const lengthH = (p: Phase, now: number): number => Math.max(0, (Math.min(p.endTs ?? now, now) - p.startTs) / 3_600_000);

export function phaseRows(t: Trip, now: number): { kind: PhaseKind; title: string; when: string; detail: string }[] {
  const zone = tripZones(t);
  return t.phases.map((p) => {
    const tm = p.time;
    const time = tm.movingS === null ? `driving, stopped, idle: — ${WORDS.noRecording}`
      : `driving ${hoursText(tm.movingS / 3600)} · stopped ${hoursText((tm.stoppedS ?? 0) / 3600)} · idle ${hoursText((tm.idleS ?? 0) / 3600)} · engine off ${hoursText((tm.offS ?? 0) / 3600)}${(tm.unrecordedS ?? 0) >= 60 ? ` · not recorded ${hoursText((tm.unrecordedS ?? 0) / 3600)}` : ''}`;
    const miles = p.kind === 'loaded' ? `${numMiles(t.miles.loaded)} · ` : '';
    return {
      kind: p.kind, title: PHASE_WORD[p.kind],
      when: `${dayTime(p.startTs, p.kind === 'delivery' ? zone.to : zone.from)} → ${p.endTs === null ? 'now' : dayTime(p.endTs, p.kind === 'pickup' ? zone.from : zone.to)} · ${hoursText(lengthH(p, now))}`,
      detail: `${miles}${time}`,
    };
  });
}

const momentText = (a: At | null, zone: string): string => (a === null ? '—' : `${dayTime(a.ts, zone)} · ${MOMENT_SRC[a.src] ?? a.src}`);

/** The four moments of §3.1 and where each came from: `Bot`, `Logger`, `≈ Appointment`, `Corrected`. */
export function momentRows(t: Trip): { label: string; value: string }[] {
  const zone = tripZones(t);
  return [
    { label: 'Arrived at the shipper', value: momentText(t.pickup.arrive, zone.from) },
    { label: 'Left the shipper', value: momentText(t.pickup.depart, zone.from) },
    { label: 'Arrived at the receiver', value: momentText(t.delivery.arrive, zone.to) },
    { label: 'Left the receiver', value: momentText(t.delivery.depart, zone.to) },
  ];
}

export function phaseBar(t: Trip, now: number): HTMLElement {
  const total = t.phases.reduce((s, p) => s + lengthH(p, now), 0);
  const bar = hero({
    caption: 'The trip in time', value: hoursText(total), sub: 'shipper to receiver',
    bar: total > 0 ? { legend: true, segments: t.phases.map((p) => ({ label: PHASE_WORD[p.kind], value: lengthH(p, now), amount: hoursText(lengthH(p, now)), color: PHASE_COLOR[p.kind] })) } : undefined,
  });
  return bar;
}

export function phasesSection(t: Trip, now: number): HTMLElement {
  return h('div', { class: 'wk-phases' },
    rowGroup(phaseRows(t, now).map((p) => row({ title: p.title, subtitle: `${p.when} · ${p.detail}` })), { heading: 'Phases' }),
    rowGroup(momentRows(t).map((m) => row({ title: m.label, value: m.value })), { heading: 'The four moments', note: 'Logger: the Trip Logger saw the truck at the address. ≈ Appointment: from the load’s own times.' }));
}
