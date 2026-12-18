// The week in order (docs/WEEKS_TRIPS_PLAN.md §6.2 section 4): the week's trips and gap pieces in time order, newest
// first; the live trip, or the open gap, first. The Trips timeline draws it. Pure.
import type { Gap, GapPiece, Trip, Week, WorkModel } from '../work/types';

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
