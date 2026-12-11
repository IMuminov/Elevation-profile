import { h } from './dom';
import { row } from './listRow';
import { openSheet, type SheetHandle } from './sheet';

/** "How this is worked out": the explanatory paragraphs that used to sit above every card, behind one tap. */
export function openInfoSheet(title: string, paragraphs: readonly string[], opener?: HTMLElement | null): SheetHandle {
  return openSheet({
    title,
    opener,
    content: h('div', { class: 'ns-info' }, ...paragraphs.map((p) => h('p', {}, p))),
  });
}

/** A list row that opens the info sheet. */
export function infoRow(paragraphs: readonly string[], title = 'How this is worked out'): HTMLElement {
  const r = row({ title, icon: 'receipt', onClick: () => openInfoSheet(title, paragraphs, r) });
  return r;
}
