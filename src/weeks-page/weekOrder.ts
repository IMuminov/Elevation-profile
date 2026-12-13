// The week in order (docs/WEEKS_TRIPS_PLAN.md §6.2 section 4): the week's trips and gap pieces in time order, newest
// first; the live trip, or the open gap, first. `weekItems` is pure.
import { h } from '../ui/dom';
import type { Gap, GapPiece, Trip, Week, WorkModel } from '../work/types';
import { gapRow } from './gapRow';
import { tripCard } from './tripCard';
import { WORDS } from './words';

export type WeekItem = { kind: 'trip'; trip: Trip; at: number } | { kind: 'gap'; piece: GapPiece; gap: Gap | null; at: number };

export function weekItems(week: Week, model: Pick<WorkModel, 'gaps' | 'current' | 'openGap'>): WeekItem[] {
  const gapOf = new Map(model.gaps.map((g) => [g.id, g]));
  const items: WeekItem[] = [
    ...week.trips.map((t): WeekItem => ({ kind: 'trip', trip: t, at: t.startTs ?? 0 })),
    ...week.between.pieces.map((p): WeekItem => ({ kind: 'gap', piece: p, gap: gapOf.get(p.gapId) ?? null, at: p.startTs })),
  ];
  const lastOpen = model.openGap?.pieces[model.openGap.pieces.length - 1] ?? null;
  const live = (i: WeekItem): boolean => (i.kind === 'trip' ? i.trip.id === model.current?.id : lastOpen !== null && i.piece.gapId === lastOpen.gapId && i.piece.startTs === lastOpen.startTs);
  // newest first; a booked trip ahead of now sorts by its planned start like any other
  return items.sort((a, b) => Number(live(b)) - Number(live(a)) || b.at - a.at);
}

export function weekOrder(week: Week, model: WorkModel, now: number, openTrip: (t: Trip, opener: HTMLElement) => void, openGap: (p: GapPiece, gap: Gap | null, opener: HTMLElement) => void): HTMLElement {
  const items = weekItems(week, model);
  if (!items.length) return h('section', { class: 'ns-group' }, h('h2', { class: 'ns-group-title' }, 'The week in order'), h('p', { class: 'ns-note' }, WORDS.noTrips));
  return h('section', { class: 'ns-group wk-order' }, h('h2', { class: 'ns-group-title' }, 'The week in order'),
    h('div', { class: 'wk-items' }, ...items.map((i) => (i.kind === 'trip' ? tripCard(i.trip, now, openTrip) : gapRow(i.piece, i.gap, now, openGap)))));
}
