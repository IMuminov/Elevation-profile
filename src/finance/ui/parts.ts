import { h } from '../../ui/dom';
import { CATEGORY_LABEL, usd } from '../format';
import type { Entry } from '../types';

export const empty = (text: string): HTMLElement => h('p', { class: 'fin-empty' }, text);

export function retryBar(message: string, retry: () => void): HTMLElement {
  return h('div', { class: 'fin-retry', role: 'alert' }, h('span', null, message),
    h('button', { type: 'button', class: 'fin-btn', onclick: retry }, 'Retry'));
}

export function badge(text: string, kind: 'est' | 'act' | 'pend' | 'off' = 'est'): HTMLElement {
  return h('span', { class: `fin-badge fin-badge-${kind}` }, text);
}

/** Money cell: pending amounts say so instead of showing $0. */
export const money = (cents: number | null, pendingText = 'Pending'): HTMLElement =>
  cents == null ? h('span', { class: 'fin-pending' }, pendingText) : h('span', { class: 'fin-money' }, usd(cents));

export function entryRow(e: Entry, onOpen?: () => void): HTMLElement {
  const sub = [CATEGORY_LABEL[e.category], e.load_ref ? `Load ${e.load_ref}` : 'Week level', e.derived ? 'from settings' : e.source === 'manual' ? 'manual' : e.source].join(' · ');
  const body = [
    h('span', { class: 'fin-row-main' },
      h('span', { class: 'fin-row-title' }, e.description || CATEGORY_LABEL[e.category]),
      h('span', { class: 'fin-row-sub' }, `${e.posting_date} · ${sub}`),
      e.counted ? null : h('span', { class: 'fin-row-sub fin-why' }, `Not counted: ${e.why ?? ''}`)),
    h('span', { class: 'fin-row-side' }, badge(e.status === 'actual' ? 'Actual' : 'Estimate', e.status === 'actual' ? 'act' : 'est'),
      h('span', { class: e.counted ? 'fin-money' : 'fin-money fin-struck' }, usd(e.amount_cents))),
  ];
  return onOpen
    ? h('button', { type: 'button', class: 'fin-row', onclick: onOpen }, body)
    : h('div', { class: 'fin-row' }, body);
}

export const compact = (xs: (HTMLElement | null)[]): HTMLElement[] => xs.filter((x): x is HTMLElement => x !== null);
