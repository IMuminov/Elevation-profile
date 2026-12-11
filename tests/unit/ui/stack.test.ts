// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createSegmented } from '../../../src/ui/segmented';
import { createStack } from '../../../src/ui/stack';
import { h } from '../../../src/ui/dom';

const tick = () => new Promise((r) => setTimeout(r, 20));

describe('createStack', () => {
  it('pushes a history entry per screen, and Back (popstate) drops the top screen', async () => {
    const stack = createStack(h('div', {}, 'page'));
    document.body.append(stack.el);
    const before = history.length;
    stack.push({ title: 'One', content: h('p', {}, '1') });
    stack.push({ title: 'Two', content: h('p', {}, '2') });
    expect(stack.depth()).toBe(2);
    expect(history.length).toBe(before + 2);
    history.back();
    await tick();
    expect(stack.depth()).toBe(1);
    history.back();
    await tick();
    expect(stack.depth()).toBe(0);
  });

  it('the on-screen back button goes through history, and reset() drops everything', async () => {
    const stack = createStack(h('div', {}, 'page'));
    document.body.append(stack.el);
    stack.push({ title: 'One', content: h('p', {}, '1') });
    stack.el.querySelector<HTMLButtonElement>('.ns-back')!.click();
    await tick();
    expect(stack.depth()).toBe(0);
    stack.push({ title: 'A', content: h('p', {}) });
    stack.push({ title: 'B', content: h('p', {}) });
    stack.reset();
    expect(stack.depth()).toBe(0);
  });

  it('marks the covered screens inert so focus cannot reach them', () => {
    const base = h('div', {}, 'page');
    const stack = createStack(base);
    document.body.append(stack.el);
    stack.push({ title: 'One', content: h('p', {}) });
    expect(base.hasAttribute('inert')).toBe(true);
    stack.reset();
    expect(base.hasAttribute('inert')).toBe(false);
  });
});

describe('createSegmented', () => {
  const store = () => {
    const d: Record<string, string> = {};
    return { getItem: (k: string) => d[k] ?? null, setItem: (k: string, v: string) => { d[k] = v; }, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 } as unknown as Storage;
  };
  const items = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] as const;

  it('remembers the chosen segment for the next visit', () => {
    const storage = store();
    const first = createSegmented({ items, label: 'x', key: 'page', storage });
    first.set('b');
    const second = createSegmented({ items, label: 'x', key: 'page', storage });
    expect(second.value()).toBe('b');
    expect(second.el.querySelector('[aria-selected="true"]')?.textContent).toBe('B');
  });
  it('uses tab roles and arrow keys', () => {
    const seen: string[] = [];
    const seg = createSegmented({ items, label: 'x', storage: null, onChange: (id) => seen.push(id) });
    expect(seg.el.querySelector('[role="tablist"]')).not.toBeNull();
    seg.el.querySelector('.ns-seg')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(seen).toEqual(['b']);
  });
});
