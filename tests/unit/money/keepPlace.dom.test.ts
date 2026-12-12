// @vitest-environment jsdom
// Money rebuilds its body when its data changes: the focused control and the scroll come back (finance-page/keepPlace.ts).
import { describe, expect, it } from 'vitest';
import { focusKey, rememberPlace } from '../../../src/finance-page/keepPlace';

const build = (root: HTMLElement): void => {
  root.replaceChildren(...['a', 'b', 'c'].map((id) => {
    const b = document.createElement('button');
    b.textContent = id;
    b.setAttribute('data-id', id);
    return b;
  }));
  const named = document.createElement('input');
  named.setAttribute('aria-label', 'Truck payment "weekly"');
  root.append(named);
};

describe('rememberPlace', () => {
  it('puts focus back on the same control after a rebuild (by data id, else by label)', () => {
    const root = document.createElement('div');
    document.body.append(root);
    build(root);
    root.querySelector<HTMLElement>('[data-id="b"]')!.focus();
    let restore = rememberPlace(root);
    build(root);
    expect(document.activeElement).toBe(document.body); // the rebuild dropped it
    restore();
    expect(document.activeElement).toBe(root.querySelector('[data-id="b"]'));

    root.querySelector('input')!.focus();
    restore = rememberPlace(root);
    build(root);
    restore();
    expect(document.activeElement).toBe(root.querySelector('input'));
    root.remove();
  });
  it('puts the scroll of the root and its parents back', () => {
    const outer = document.createElement('div');
    const root = document.createElement('div');
    outer.append(root);
    document.body.append(outer);
    build(root);
    outer.scrollTop = 120;
    const restore = rememberPlace(root);
    outer.scrollTop = 0; // as a rebuild that briefly shrank the page would
    restore();
    expect(outer.scrollTop).toBe(120);
    outer.remove();
  });
  it('leaves focus alone when the rebuild kept it, and when it was outside', () => {
    const root = document.createElement('div');
    const out = document.createElement('button');
    document.body.append(root, out);
    build(root);
    out.focus();
    const restore = rememberPlace(root);
    build(root);
    restore();
    expect(document.activeElement).toBe(out);
    root.remove(); out.remove();
  });
  it('focusKey: an attribute selector and the index among its matches', () => {
    const root = document.createElement('div');
    build(root);
    expect(focusKey(root, root.querySelector('[data-id="c"]')!)).toEqual({ selector: 'button[data-id="c"]', index: 0 });
    expect(focusKey(root, root.querySelector('input')!)).toEqual({ selector: 'input[aria-label="Truck payment \\"weekly\\""]', index: 0 });
  });
});
