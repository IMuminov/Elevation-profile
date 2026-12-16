// Today's "Stops" group: one row per button that applies now (Picked up / Delivered) for the load it applies to. One tap
// saves the time now (with Undo); "Other time" opens the sheet. Pure view: the caller redraws it when the loads change.
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { row, rowGroup } from '../ui/listRow';
import { stampWithUndo, openStampSheet } from './stampSheet';
import { stampChoices, STAMP_WORD, type StampKind } from './stamps';

const ICON: Record<StampKind, 'download' | 'pin'> = { pickedUp: 'download', delivered: 'pin' };

/** Null when nothing applies (no load waits for a tap). */
export function stampsGroup(loads: readonly Load[], now: number): HTMLElement | null {
  const choices = stampChoices(loads, now);
  if (!choices.length) return null;
  const rows = choices.flatMap(({ kind, load }) => {
    const main: HTMLElement = row({ title: `${kind === 'pickedUp' ? '📦' : '🏁'} ${STAMP_WORD[kind]}`, subtitle: routeTitle(load), icon: ICON[kind], onClick: () => { stampWithUndo(load, kind, undefined, loads, main); } });
    const other: HTMLElement = row({ title: `${STAMP_WORD[kind]} at another time`, subtitle: routeTitle(load), onClick: () => openStampSheet({ load, kind, opener: other, loads }) });
    return [main, other];
  });
  return rowGroup(rows, { heading: 'Stops' });
}

/** A key that changes when the group would: the ids and the taps. */
export const stampsKey = (loads: readonly Load[], now: number): string =>
  stampChoices(loads, now).map((c) => `${c.kind}:${c.load.id}`).join('|');
