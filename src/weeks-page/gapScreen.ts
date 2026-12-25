// A gap's screen (docs/WEEKS_TRIPS_PLAN.md §6.2 section 4, Part 8), pushed from its row in the week: when it ran, its
// empty miles, its hours (driving · idle · engine off · not recorded), its recorded stops and its fuel. A gap cut by a
// Monday shows the piece in the week it was opened from. Every figure is the work model's (I5).
import { h } from '../ui/dom';
import { hero } from '../ui/hero';
import { row, rowGroup } from '../ui/listRow';
import type { Gap, GapPiece, Trip } from '../work/types';
import { gapText } from './gapRow';
import { stopsSection } from './stopsSection';
import { hoursText, pct, WORDS } from './words';

/** Driving · idle · engine off · not recorded of the piece (seconds), or null without a recording. */
export function gapHours(p: GapPiece, now: number): { label: string; s: number; color: string }[] | null {
  const t = p.time;
  if (t.movingS === null) return null;
  const lenS = Math.max(0, (Math.min(p.endTs, now) - p.startTs) / 1000);
  const drive = Math.min(lenS, t.movingS), unrec = Math.min(lenS - drive, t.unrecordedS ?? 0);
  const idle = Math.min(lenS - drive - unrec, t.idleS ?? 0);
  return [
    { label: 'Driving empty', s: drive, color: 'var(--viz-2)' },
    { label: 'Idle (engine on)', s: idle, color: 'var(--grade-4)' },
    { label: 'Stopped, engine off', s: lenS - drive - unrec - idle, color: 'var(--act-stop)' },
    { label: 'Not recorded', s: unrec, color: 'var(--viz-dim)' },
  ];
}

export function gapScreen(p: GapPiece, gap: Gap | null, now: number, trips: readonly Trip[] = []): HTMLElement {
  const g = gapText(p, gap, now, trips);
  const end = Math.min(p.endTs, now);
  const parts = gapHours(p, now);
  const total = Math.max(0, (end - p.startTs) / 1000);
  const top = hero({
    caption: g.title, value: hoursText(total / 3600), sub: g.line,
    bar: parts && total > 0 ? { legend: true, segments: parts.map((x) => ({ label: x.label, value: x.s, amount: `${hoursText(x.s / 3600)} · ${pct(x.s / total)}`, color: x.color })) } : undefined,
  });
  const stops = (gap?.stops ?? []).filter((s) => s.startTs >= p.startTs && s.startTs < end);
  const cut = gap && (gap.startTs !== p.startTs || (gap.endTs ?? now) > p.endTs) ? 'Part of a longer stretch between loads: this week’s part.' : undefined;
  return h('div', { class: 'ns-content wk-gap-screen', 'data-gap': p.gapId },
    top,
    rowGroup(g.details.map((d) => row({ title: d.label, value: d.value })), { heading: WORDS.between, note: cut }),
    stopsSection(stops, null, p.time.movingS !== null));
}
