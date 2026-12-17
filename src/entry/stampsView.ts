// Today's stop buttons: one per stop that applies now (Picked up / Delivered) for the load it applies to, as a capsule
// floating over the bottom of the page (owner, 2026-12-17). One tap saves the time now (with Undo); "… at another time"
// is a row that opens the sheet. Pure view: the caller redraws it when the loads change.
import type { Load } from '../loads/api';
import { routeTitle } from '../loads/format';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';
import { stampWithUndo, openStampSheet } from './stampSheet';
import { stampChoices, STAMP_WORD, type StampKind } from './stamps';

const ICON: Record<StampKind, 'download' | 'flag'> = { pickedUp: 'download', delivered: 'flag' };

export interface StampParts {
  /** The one-tap buttons (📦 Picked up / 🏁 Delivered), each a capsule floating over the bottom of Today. */
  capsules: HTMLElement[];
  /** "Delivered at another time" rows, for the rows card. */
  others: HTMLElement[];
}

/** Null when nothing applies (no load waits for a tap). */
export function stampParts(loads: readonly Load[], now: number): StampParts | null {
  const choices = stampChoices(loads, now);
  if (!choices.length) return null;
  // the mock-up's capsule: a flag and the word; the load it is for is read out, not drawn
  const capsules = choices.map(({ kind, load }) => {
    const b: HTMLElement = h('button', { type: 'button', class: 'td-capsule', 'data-fkey': `stamp:${kind}:${load.id}`, onclick: () => { stampWithUndo(load, kind, undefined, loads, b); } },
      icon(ICON[kind], 18), h('span', { class: 'td-capsule-word' }, STAMP_WORD[kind]), h('span', { class: 'sr-only' }, ` · ${routeTitle(load)}`));
    return b;
  });
  const others = choices.map(({ kind, load }) => {
    const other: HTMLElement = h('button', { type: 'button', class: 'td-row', 'data-fkey': `stamp-other:${kind}:${load.id}`, onclick: () => openStampSheet({ load, kind, opener: other, loads }) },
      h('span', { class: 'td-row-word' }, `${STAMP_WORD[kind]} at another time`), h('span', { class: 'sr-only' }, ` · ${routeTitle(load)}`), icon('chevronRight', 14));
    return other;
  });
  return { capsules, others };
}

/** A key that changes when the group would: the ids and the taps. */
export const stampsKey = (loads: readonly Load[], now: number): string =>
  stampChoices(loads, now).map((c) => `${c.kind}:${c.load.id}`).join('|');
