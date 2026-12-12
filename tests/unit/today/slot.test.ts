// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createSlot } from '../../../src/today/slot';
import { h } from '../../../src/ui/dom';

describe('createSlot', () => {
  it('rebuilds only when the key changes', () => {
    const s = createSlot();
    let builds = 0;
    const build = () => { builds++; return h('p', null, 'x'); };
    expect(s.show('a', build)).toBe(true);
    expect(s.show('a', build)).toBe(false);
    expect(builds).toBe(1);
    expect(s.show('b', build)).toBe(true);
    expect(builds).toBe(2);
    s.show('none', () => null);
    expect(s.el.childNodes.length).toBe(0);
  });

  it('gives the focus back to the control with the same focus key after a rebuild', () => {
    const s = createSlot();
    document.body.append(s.el);
    const card = (n: number) => h('div', null, h('button', { 'data-fkey': 'currency' }, `$${n}`), h('button', { 'data-fkey': 'open-load' }, 'Open'));
    s.show('1', () => card(1));
    s.el.querySelector<HTMLButtonElement>('[data-fkey="currency"]')!.focus();
    s.show('2', () => card(2));
    const active = document.activeElement as HTMLElement;
    expect(active.dataset.fkey).toBe('currency');
    expect(active.textContent).toBe('$2');
    s.el.remove();
  });
});
