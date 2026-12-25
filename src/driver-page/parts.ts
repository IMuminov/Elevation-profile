// The pieces the habit screens share.
import { h } from '../ui/dom';

export const content = (...children: (Node | null)[]): HTMLElement => h('div', { class: 'ns-content hb' }, ...children.filter((c): c is Node => c !== null));

export const emptyCard = (text: string, ...more: HTMLElement[]): HTMLElement => h('section', { class: 'ns-empty' }, h('p', null, text), ...more);

export const card = (title: string, sub: string | null, ...children: (Node | null)[]): HTMLElement =>
  h('article', { class: 'hb-card' }, h('header', null, h('h3', null, title), sub === null ? null : h('span', { class: 'hb-muted' }, sub)), ...children.filter((c): c is Node => c !== null));

export const line = (text: string, cls?: string): HTMLElement => h('p', { class: cls }, text);
